// 매일 전 종목 계산 — 평일 장 마감 뒤 GitHub Actions(.github/workflows/daily.yml)가 실행해 data/daily.json을 만든다.
// 직접 실행: node tools/build-daily.mjs   (FORCE=1 이면 같은 날짜여도 다시 만듦)
// 시세: 네이버 증권(비공식, 키 없음). 코스피·코스닥 보통주(ETF·ETN·우선주·스팩·리츠·거래정지 제외).
// 만드는 것: RS 등급 · 미너비니 · CANSLIM · 조건별 종목 수 · 어제 대비 새로 걸림/빠짐 · 시장폭 · 시장 날씨 · 업종 순위 · 조건 성적표
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';

const root = new URL('..', import.meta.url);
const ctx = vm.createContext({ console, Math, Number, Array, Object, Set, Map, JSON, Infinity, NaN, isFinite, String, Date });
for (const f of ['signal.js', 'lead.js']) vm.runInContext(fs.readFileSync(new URL(f, root), 'utf8').replace(/^const (KS|LEAD) =/m, 'globalThis.$1 ='), ctx, { filename: f });
const { KS, LEAD } = ctx;

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36';
const HDR = { 'User-Agent': UA, Referer: 'https://m.stock.naver.com/' };
const OUT = new URL('data/daily.json', root);
const DAYS = 720;          // 일봉을 받는 기간(달력 일) — 약 480거래일: RS(1년)를 과거 200일치까지 계산하려고
const WIN = 200;           // 조건 성적표·어제 비교에 쓰는 최근 거래일 수
const HZ = [5, 20, 60];    // 성적표: 신호 뒤 며칠
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (s) => { const n = Number(String(s == null ? '' : s).replace(/[,+%]/g, '')); return Number.isFinite(n) ? n : null; };
const kst = (d = new Date()) => new Date(d.getTime() + 9 * 3600e3);
const ymd = (d) => kst(d).toISOString().slice(0, 10).replace(/-/g, '');
const dt = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) - 9 * 3600e3; // 앱과 같은 봉 시각(한국 자정)

async function getJson(url, tries = 3, headers = HDR) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers }); if (r.ok) return await r.json(); last = '응답 ' + r.status; } catch (e) { last = e.message; }
    await sleep(600 * (k + 1));
  }
  throw new Error(`${last} — ${url}`);
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { error: e.message }; } } }));
  return out;
}
const candles = (a) => (Array.isArray(a) ? a : []).map((k) => ({ t: dt(k.localDate), o: k.openPrice, h: k.highPrice, l: k.lowPrice, c: k.closePrice, v: k.accumulatedTradingVolume })).filter((k) => k.o > 0 && k.c > 0 && k.h > 0 && k.l > 0);
const SRC = { yahoo: 0, yahooIdx: 0 };

/* 예비 출처: 야후 파이낸스 chart(비공식, 키 없음). 종목 005930.KS / 코스닥 .KQ / 지수 ^KS11·^KQ11 */
async function yahoo(sym) {
  const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=2y&interval=1d`, 2, {}); // 야후는 브라우저 흉내 헤더를 붙이면 429로 막음 → 헤더 없이
  const r = j && j.chart && j.chart.result && j.chart.result[0]; if (!r || !r.timestamp) return [];
  const q = r.indicators.quote[0];
  return r.timestamp.map((ts, i) => ({ t: dt(ymd(new Date(ts * 1000))), o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 }))
    .filter((k) => k.o > 0 && k.c > 0 && k.h > 0 && k.l > 0).filter((k, i, a) => !i || a[i - 1].t !== k.t);
}

/* OpenDART(무료, 키 필요 — GitHub 저장소 Secrets의 DART_API_KEY): 공식 재무제표의 기본주당이익(EPS)
 * 분기: 최근 분기보고서의 당기 3개월 vs 전기 같은 3개월 / 연간: 최근 사업보고서 당기 vs 전기 */
const DART = process.env.DART_API_KEY || '';
function unzipFirst(buf) { // zip 안 첫 파일 꺼내기(corpCode.xml은 파일 하나짜리 zip)
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip 형식이 아님');
  const cd = buf.readUInt32LE(e + 16), method = buf.readUInt16LE(cd + 10), size = buf.readUInt32LE(cd + 20), lho = buf.readUInt32LE(cd + 42);
  const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28), data = buf.subarray(start, start + size);
  return method === 0 ? data : zlib.inflateRawSync(data);
}
async function dartCorpMap() {
  const r = await fetch(`https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${DART}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf[0] !== 0x50) throw new Error('corpCode 응답 오류: ' + buf.subarray(0, 200).toString());
  const xml = unzipFirst(buf).toString('utf8'), map = new Map();
  for (const m of xml.matchAll(/<corp_code>(\d+)<\/corp_code>[\s\S]*?<stock_code>\s*([0-9A-Z]{6})\s*<\/stock_code>/g)) map.set(m[2], m[1]);
  return map;
}
// 지금 날짜로 '나와 있을' 최근 보고서 후보(늦게 내는 회사를 위해 한 단계 앞 것도)
function dartReports(asOfYmd) {
  const y = +asOfYmd.slice(0, 4), md = +asOfYmd.slice(4, 8);
  const q = md >= 1116 ? [[y, '11014'], [y, '11012']] : md >= 815 ? [[y, '11012'], [y, '11013']] : md >= 516 ? [[y, '11013'], [y - 1, '11014']] : [[y - 1, '11014'], [y - 1, '11012']];
  const a = md >= 401 ? [[y - 1, '11011'], [y - 2, '11011']] : [[y - 2, '11011'], [y - 3, '11011']];
  return { q, a };
}
const amt = (s) => { const n = Number(String(s ?? '').replace(/,/g, '')); return String(s ?? '').trim() !== '' && Number.isFinite(n) ? n : null; };
async function dartEps(corp, tries, quarter) {
  for (const [yr, rc] of tries) {
    for (const fs_ of ['CFS', 'OFS']) {
      const j = await getJson(`https://opendart.fss.or.kr/api/fnlttSinglAcntAll.json?crtfc_key=${DART}&corp_code=${corp}&bsns_year=${yr}&reprt_code=${rc}&fs_div=${fs_}`, 2);
      if (j.status === '020') throw new Error('OpenDART 하루 한도 초과');
      if (j.status !== '000' || !Array.isArray(j.list)) continue;
      const row = j.list.find((x) => /BasicEarningsLossPerShare/.test(x.account_id || '')) || j.list.find((x) => /기본\s*주당\s*(순)?이익/.test(x.account_nm || ''));
      if (!row) continue;
      const cur = amt(row.thstrm_amount), prev = quarter ? amt(row.frmtrm_q_amount ?? row.frmtrm_amount) : amt(row.frmtrm_amount);
      if (cur == null || prev == null) continue;
      return { last: `${yr}${rc}`, eps: cur, prevEps: prev, growth: prev > 0 && cur > 0 ? (cur / prev - 1) * 100 : null, turn: prev <= 0 && cur > 0 };
    }
  }
  return null;
}

/* 공식 종가 교차 점검용(키 필요 — 공공데이터포털 DATA_GO_KR_KEY, KRX Open API KRX_API_KEY) + FDR 공개 캐시(키 없음) */
const DGK = process.env.DATA_GO_KR_KEY || '', KRXK = process.env.KRX_API_KEY || '';

/* 1) 종목 목록 */
const MKTS = ['KOSPI', 'KOSDAQ'];
const list = [];
let marketStatus = '';
for (const [m, mk] of MKTS.entries()) {
  for (let page = 1; page <= 40; page++) {
    const j = await getJson(`https://m.stock.naver.com/api/stocks/marketValue/${mk}?page=${page}&pageSize=100`);
    marketStatus = marketStatus || j.marketStatus || '';
    for (const s of j.stocks || []) {
      if (s.stockEndType !== 'stock' || !/^[0-9A-Z]{5}0$/.test(s.itemCode)) continue;      // 보통주만(우선주는 끝자리가 0이 아님)
      if (/스팩|리츠$|ETN/.test(s.stockName)) continue;
      if (s.tradeStopType && s.tradeStopType.name && s.tradeStopType.name !== 'TRADING') continue;
      list.push({ code: s.itemCode, name: s.stockName, m, val: num(s.accumulatedTradingValue), cap: num(s.marketValue) }); // val: 백만 원, cap: 억 원
    }
    if (!j.stocks || j.stocks.length < 100) break;
  }
}
log('종목', list.length, '개', marketStatus);
if (list.length < 1500) throw new Error('종목 목록이 너무 적습니다 — 네이버 응답이 바뀌었을 수 있음');

/* 2) 업종 */
const secs = [], secOf = new Map();
{
  const g = await getJson('https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=100');
  for (const x of g.groups || []) secs.push({ no: x.no, name: x.name, pct: num(x.changeRate) });
  await pool(secs, 6, async (s, si) => {
    for (let page = 1; page <= 10; page++) {
      const j = await getJson(`https://m.stock.naver.com/api/stocks/industry/${s.no}?page=${page}&pageSize=100`);
      for (const x of j.stocks || []) if (!secOf.has(x.itemCode)) secOf.set(x.itemCode, si);
      if (!j.stocks || j.stocks.length < 100) break;
    }
  });
  log('업종', secs.length, '개 · 업종이 정해진 종목', secOf.size);
}

/* 3) 지수·종목 일봉 */
const start = ymd(new Date(Date.now() - DAYS * 86400e3)), end = ymd(new Date());
const idx = {};
const YIDX = { KOSPI: '^KS11', KOSDAQ: '^KQ11' };
for (const mk of MKTS) {
  try { idx[mk] = candles(await getJson(`https://api.stock.naver.com/chart/domestic/index/${mk}/day?startDateTime=${start}0000&endDateTime=${end}2359`)); }
  catch (e) { log('네이버 지수 실패 → 야후로', mk, e.message); idx[mk] = await yahoo(YIDX[mk]); SRC.yahooIdx++; }
}
const asOfT = idx.KOSPI[idx.KOSPI.length - 1].t, asOf = ymd(new Date(asOfT));
log('지수 일봉', idx.KOSPI.length, idx.KOSDAQ.length, '마지막', asOf);

// 같은 날짜가 이미 만들어져 있고 장 마감 자료였으면 다시 만들지 않음(하루 두 번 실행해도 커밋은 한 번)
try {
  const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  if (!process.env.FORCE && prev.asOf === asOf && prev.status === 'CLOSE' && marketStatus === 'CLOSE') { log('이미 같은 날짜(', asOf, ') 자료가 있음 — 건너뜀'); process.exit(0); }
} catch { /* 처음 */ }

const got = await pool(list, 10, async (s) => candles(await getJson(`https://api.stock.naver.com/chart/domestic/item/${s.code}/day?startDateTime=${start}0000&endDateTime=${end}2359`)));
if (process.env.TEST_YAHOO) for (let k = 0; k < +process.env.TEST_YAHOO; k++) got[k] = { error: '시험: 네이버 실패 흉내' }; // 예비 출처 시험용
// 네이버에서 못 받은 종목은 야후(비공식, 키 없음)로 한 번 더 — 예비 출처
const miss = list.filter((s, k) => !Array.isArray(got[k]) || !got[k].length);
if (miss.length) {
  const yg = await pool(miss, 4, (s) => yahoo(`${s.code}.${s.m === 0 ? 'KS' : 'KQ'}`));
  miss.forEach((s, k) => { if (Array.isArray(yg[k]) && yg[k].length) { got[list.indexOf(s)] = yg[k]; s.src = 'Y'; SRC.yahoo++; } });
  log('네이버 실패', miss.length, '→ 야후로 채움', SRC.yahoo);
}
let fail = 0;
list.forEach((s, k) => { if (Array.isArray(got[k]) && got[k].length) s.cs = got[k]; else { s.cs = []; fail++; } });
log('일봉 받음', list.length - fail, '/', list.length);
if (fail > list.length * 0.2) throw new Error(`일봉을 못 받은 종목이 너무 많습니다(${fail}개) — 기존 자료를 그대로 둠`);

/* 4) 종목별 지표 */
const idxMap = MKTS.map((mk) => new Map(idx[mk].map((k) => [k.t, k.c])));
const dates = MKTS.map((mk) => idx[mk].slice(-(WIN + 1)).map((k) => k.t)); // 시장별 최근 거래일
const live = list.filter((s) => s.cs.length >= 2 && s.cs[s.cs.length - 1].t >= asOfT - 10 * 86400e3); // 오래 거래 없는 종목 제외
for (const s of live) {
  const cs = s.cs, c = cs.map((k) => k.c), n = cs.length;
  s.ic = cs.map((k) => (idxMap[s.m].has(k.t) ? idxMap[s.m].get(k.t) : null));
  s.at = new Map(cs.map((k, i) => [k.t, i]));
  s.M = { 40: LEAD.sma(c, 40), 50: LEAD.sma(c, 50), 150: LEAD.sma(c, 150), 200: LEAD.sma(c, 200) };
  s.v50 = LEAD.sma(cs.map((k) => k.v), 50);
  s.hi = LEAD.rollMax(cs.map((k) => k.h), 250); s.lo = LEAD.rollMin(cs.map((k) => k.l), 250);
  s.raw = new Map(); for (let i = Math.max(0, n - WIN - 6); i < n; i++) { const r = LEAD.rsRaw(c, s.ic, i); if (r != null) s.raw.set(i, r); }
  s.I = n >= 61 ? KS.ind(cs) : null;
  s.rs = new Map();
}
log('지표 계산', live.length, '종목');

/* 5) 날짜마다 같은 시장 안 RS 백분위 */
for (const [m] of MKTS.entries()) {
  const mem = live.filter((s) => s.m === m);
  for (const t of dates[m]) {
    const row = mem.map((s) => { const i = s.at.get(t); return i != null && s.raw.has(i) ? [s, i, s.raw.get(i)] : null; }).filter(Boolean);
    const r = LEAD.ratings(row.map((x) => x[2]));
    row.forEach(([s, i], k) => s.rs.set(i, r[k]));
  }
}

/* 6) 조건(봉마다) — 기존 9가지 + 미너비니 + RS 90 */
const KP = Object.keys(KS.PRESETS);
const PLIST = [...KP.map((k) => [k, KS.PRESETS[k].name]), ['mm', '미너비니 추세 템플릿(8/8)'], ['rs90', 'RS 90↑ + 50일선 위'], ['cs5', 'CANSLIM 5개 이상']];
const PK = PLIST.map((p) => p[0]);
function hitBits(s, i) {
  let b = 0;
  if (s.I && i >= 60) KP.forEach((k, j) => { try { if (KS.PRESETS[k].test(s.cs, s.I, i)) b |= 1 << j; } catch { /* 자료 부족 */ } });
  const rs = s.rs.get(i), closes = s.cl || (s.cl = s.cs.map((k) => k.c));
  const mm = LEAD.mmChecks(closes, s.M, i, s.hi[i], s.lo[i], rs);
  if (mm.every(Boolean)) b |= 1 << PK.indexOf('mm');
  if (rs != null && rs >= 90 && LEAD.ok(s.M[50][i]) && closes[i] > s.M[50][i]) b |= 1 << PK.indexOf('rs90');
  return { b, mm: LEAD.bits(mm) };
}
for (const s of live) {
  s.hits = new Map();
  const n = s.cs.length;
  for (let i = Math.max(1, n - WIN - 1); i < n; i++) if (s.rs.has(i) || i >= n - 2) s.hits.set(i, hitBits(s, i));
}
log('조건 계산 끝');

/* 7) 시장폭(시장별 최근 21거래일) */
const breadth = MKTS.map((mk, m) => {
  const mem = live.filter((s) => s.m === m);
  return dates[m].slice(-21).map((t) => {
    let n = 0, up4 = 0, dn4 = 0, a50 = 0, a200 = 0, a40 = 0, adv = 0, dec = 0, hi = 0, lo = 0, n200 = 0;
    for (const s of mem) {
      const i = s.at.get(t); if (i == null || i < 1) continue;
      const c = s.cs[i].c, p = s.cs[i - 1].c, ch = c / p - 1; n++;
      if (ch >= 0.04) up4++; if (ch <= -0.04) dn4++; if (ch > 0) adv++; if (ch < 0) dec++;
      if (s.M[50][i] != null && c > s.M[50][i]) a50++; if (s.M[40][i] != null && c > s.M[40][i]) a40++;
      if (s.M[200][i] != null) { n200++; if (c > s.M[200][i]) a200++; }
      if (i >= 120 && s.hi[i - 1] != null && s.cs[i].h > s.hi[i - 1]) hi++;
      if (i >= 120 && s.lo[i - 1] != null && s.cs[i].l < s.lo[i - 1]) lo++;
    }
    const pc = (x, d = n) => (d ? Math.round((x / d) * 1000) / 10 : null);
    return { d: ymd(new Date(t)), n, up4, dn4, adv, dec, a50: pc(a50), a200: pc(a200, n200), t2108: pc(a40), hi, lo };
  });
});
log('시장폭 끝');

/* 8) 시장 날씨 */
const weather = MKTS.map((mk, m) => { const b = breadth[m][breadth[m].length - 1]; return LEAD.weather(idx[mk], b ? { above50: b.a50, hi: b.hi, lo: b.lo } : null); });
log('시장 날씨', weather.map((w) => w && w.score).join(' / '));

/* 9) CANSLIM — RS 70 이상·50일선 위 후보만 재무·수급을 받아 계산 */
const today = (s) => s.cs.length - 1;
const cands = live.filter((s) => { const i = today(s), rs = s.rs.get(i); return rs != null && rs >= 70 && LEAD.ok(s.M[50][i]) && s.cs[i].c > s.M[50][i]; });
log('CANSLIM 후보', cands.length, '종목 — 재무·수급 받는 중');
// OpenDART 키가 있으면 공식 EPS를 먼저 쓰고, 없거나 실패하면 네이버 재무
let corpMap = null; const RP = dartReports(asOf);
if (DART) { try { corpMap = await dartCorpMap(); log('OpenDART 고유번호', corpMap.size); } catch (e) { log('OpenDART 사용 못 함:', e.message); } }
SRC.dart = 0; SRC.dartFail = 0;
await pool(cands, corpMap ? 4 : 8, async (s) => {
  const [q, y, tr] = await Promise.all([
    getJson(`https://m.stock.naver.com/api/stock/${s.code}/finance/quarter`).catch(() => null),
    getJson(`https://m.stock.naver.com/api/stock/${s.code}/finance/annual`).catch(() => null),
    getJson(`https://m.stock.naver.com/api/stock/${s.code}/trend?pageSize=20`).catch(() => null),
  ]);
  let gq = LEAD.epsGrowth(q, true), ga = LEAD.epsGrowth(y, false);
  const corp = corpMap && corpMap.get(s.code);
  if (corp) {
    try {
      const [dq, da] = [await dartEps(corp, RP.q, true), await dartEps(corp, RP.a, false)];
      if (dq) gq = dq; if (da) ga = da;
      if (dq || da) { s.epsSrc = 'D'; SRC.dart++; } else SRC.dartFail++;
    } catch (e) { SRC.dartFail++; }
  }
  const T = Array.isArray(tr) ? (tr[0] && Array.isArray(tr[0].items) ? tr.flatMap((x) => x.items) : tr) : null;
  const flow20 = T && T.length ? T.slice(0, 20).reduce((a, x) => a + (num(x.foreignerPureBuyQuant) || 0) + (num(x.organPureBuyQuant) || 0), 0) : null;
  const i = today(s);
  s.cz = LEAD.canslim({ gq: gq ? (gq.growth != null ? gq.growth : gq.turn ? 100 : -1) : null, ga: ga ? (ga.growth != null ? ga.growth : ga.turn ? 100 : -1) : null, c: s.cs[i].c, hi: s.hi[i], bigVol: LEAD.bigVolUp(s.cs, s.v50, i), rs: s.rs.get(i), flow20, weather: weather[s.m] ? weather[s.m].score : null });
  s.eps = { q: gq ? Math.round(gq.growth != null ? gq.growth : 0) : null, qTurn: gq ? gq.turn : false, a: ga ? Math.round(ga.growth != null ? ga.growth : 0) : null, aTurn: ga ? ga.turn : false };
});
for (const s of cands) if (s.cz && s.cz.n >= 5) { const i = today(s), h = s.hits.get(i); if (h) h.b |= 1 << PK.indexOf('cs5'); }
log('CANSLIM 끝', DART ? `· OpenDART EPS ${SRC.dart}종목(실패 ${SRC.dartFail})` : '· OpenDART 키 없음 → 네이버 재무');

/* 9-1) 자료 점검: 같은 날 종가를 다른 출처와 비교(1% 안이면 일치 — 네이버는 NXT 포함 등으로 조금 다를 수 있음) */
const byCode = new Map(live.map((s) => [s.code, s]));
const closeOn = (s, ymdStr) => { const i = s.at.get(dt(ymdStr)); return i == null ? null : s.cs[i].c; };
function compare(src, date, pairs, note) {
  const ok2 = pairs.filter(([a, b]) => a > 0 && b > 0), diff = ok2.map(([a, b]) => Math.abs(a / b - 1) * 100);
  return { src, date, n: ok2.length, match: ok2.length ? Math.round((diff.filter((d) => d <= 1).length / ok2.length) * 1000) / 10 : null, medDiff: ok2.length ? Math.round(LEAD.med(diff) * 100) / 100 : null, note };
}
const checks = [];
// ① FinanceDataReader 공개 캐시(키 없음, 깃허브 개인 저장소 — 점검에만 쓰고 다시 배포하지 않음)
try {
  const d = `${asOf.slice(0, 4)}-${asOf.slice(4, 6)}-${asOf.slice(6, 8)}`;
  const r = await fetch(`https://raw.githubusercontent.com/FinanceData/fdr_krx_data_cache/refs/heads/master/data/listing/krx/${d}.csv`);
  if (r.ok) {
    const lines = (await r.text()).trim().split('\n'), head = lines[0].split(','), ci = head.indexOf('Code'), cl = head.indexOf('Close');
    const pairs = []; for (const ln of lines.slice(1)) { const c = ln.split(','); const s = byCode.get(c[ci]); if (s) pairs.push([closeOn(s, asOf), num(c[cl])]); }
    checks.push(compare('FinanceDataReader 캐시', asOf, pairs, '키 없음 · 비공식'));
  } else log('FDR 캐시 없음', r.status);
} catch (e) { log('FDR 캐시 점검 실패', e.message); }
// ② 야후(키 없음): 시가총액 상위 60종목만
try {
  const top = [...live].filter((s) => s.cap).sort((a, b) => b.cap - a.cap).slice(0, 60);
  const yr = await pool(top, 4, async (s) => { const cs = await yahoo(`${s.code}.${s.m === 0 ? 'KS' : 'KQ'}`); const k = cs.find((x) => x.t === asOfT); return k ? k.c : null; });
  checks.push(compare('야후 파이낸스', asOf, top.map((s, k) => [closeOn(s, asOf), typeof yr[k] === 'number' ? yr[k] : null]), '키 없음 · 비공식 · 시총 상위 60종목'));
} catch (e) { log('야후 점검 실패', e.message); }
// ③ KRX Open API(공식, 키 필요): 그날 전 종목
if (KRXK) {
  try {
    const pairs = [];
    for (const api of ['stk_bydd_trd', 'ksq_bydd_trd']) {
      const r = await fetch(`https://data-dbg.krx.co.kr/svc/apis/sto/${api}?basDd=${asOf}`, { headers: { AUTH_KEY: KRXK } });
      const j = await r.json(); for (const x of j.OutBlock_1 || []) { const s = byCode.get(x.ISU_CD || x.ISU_SRT_CD); if (s) pairs.push([closeOn(s, asOf), num(x.TDD_CLSPRC)]); }
    }
    checks.push(compare('KRX Open API(공식)', asOf, pairs, '키 사용'));
  } catch (e) { log('KRX Open API 점검 실패', e.message); }
}
// ④ 공공데이터포털 금융위 주식시세(공식, 키 필요, 다음 영업일 13시 뒤 갱신 → 하루 전 날짜로 점검)
if (DGK) {
  try {
    const prevT = idx.KOSPI[idx.KOSPI.length - 2].t, pd = ymd(new Date(prevT)), pairs = [];
    for (let page = 1; page <= 3; page++) {
      const j = await getJson(`https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2?serviceKey=${encodeURIComponent(DGK)}&resultType=json&numOfRows=2000&pageNo=${page}&basDt=${pd}`, 2);
      const items = (((j.response || {}).body || {}).items || {}).item || [];
      for (const x of items) { const s = byCode.get(x.srtnCd); if (s) pairs.push([closeOn(s, pd), num(x.clpr)]); }
      if (items.length < 2000) break;
    }
    checks.push(compare('공공데이터포털 금융위(공식)', pd, pairs, '키 사용 · 하루 늦게 나옴'));
  } catch (e) { log('공공데이터포털 점검 실패', e.message); }
}
log('자료 점검', checks.map((c) => `${c.src} ${c.n}종목 일치 ${c.match}%`).join(' / '));

/* 10) 조건 성적표: 최근 200거래일 동안 조건에 '새로' 걸린 날 종가 → 5·20·60거래일 뒤 수익률(같은 기간 지수 대비도) */
const SB = PK.filter((k) => k !== 'cs5'); // CANSLIM은 그날 기준 실적 자료가 없어 뺌
const sbRaw = Object.fromEntries(SB.map((k) => [k, HZ.map(() => [])]));
for (const s of live) {
  const n = s.cs.length;
  for (const [i, h] of s.hits) {
    const p = s.hits.get(i - 1); if (!p || i >= n - 1) continue;
    for (const k of SB) {
      const j = PK.indexOf(k); if (!(h.b & (1 << j)) || p.b & (1 << j)) continue;
      HZ.forEach((d, z) => {
        const e = i + d; if (e >= n) return;
        const r = s.cs[e].c / s.cs[i].c - 1, ir = s.ic[e] && s.ic[i] ? s.ic[e] / s.ic[i] - 1 : null;
        sbRaw[k][z].push([r * 100, ir == null ? null : (r - ir) * 100]);
      });
    }
  }
}
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const scoreboard = SB.map((k) => ({ k, h: HZ.map((d, z) => { const a = sbRaw[k][z]; return { d, n: a.length, med: r1(LEAD.med(a.map((x) => x[0]))), win: a.length ? r1((a.filter((x) => x[0] > 0).length / a.length) * 100) : null, ex: r1(LEAD.med(a.map((x) => x[1]))) }; }) }));
log('성적표 끝');

/* 11) 업종 순위(구성 종목 RS 평균) — 오늘과 5거래일 전 */
const secAgg = secs.map((sec, si) => ({ ...sec, si, mem: live.filter((s) => secOf.get(s.code) === si) }));
const rsAt = (s, back) => { const i = today(s) - back; return s.rs.get(i); };
const avg = (xs) => { const a = xs.filter((x) => x != null); return a.length ? a.reduce((p, x) => p + x, 0) / a.length : null; };
for (const x of secAgg) {
  x.rs = avg(x.mem.map((s) => rsAt(s, 0))); x.rs5 = avg(x.mem.map((s) => rsAt(s, 5)));
  x.d1 = LEAD.med(x.mem.map((s) => { const i = today(s); return i >= 1 ? (s.cs[i].c / s.cs[i - 1].c - 1) * 100 : null; }));
  x.m1 = LEAD.med(x.mem.map((s) => { const i = today(s); return i >= 21 ? (s.cs[i].c / s.cs[i - 21].c - 1) * 100 : null; }));
  x.lead = x.mem.filter((s) => rsAt(s, 0) != null).sort((a, b) => rsAt(b, 0) - rsAt(a, 0)).slice(0, 3).map((s) => s.code);
}
const ranked = secAgg.filter((x) => x.mem.length >= 3 && x.rs != null);
const r5 = [...ranked].filter((x) => x.rs5 != null).sort((a, b) => b.rs5 - a.rs5);
ranked.sort((a, b) => b.rs - a.rs);
const sectors = ranked.map((x, k) => ({ si: x.si, name: x.name, n: x.mem.length, rank: k + 1, rank5: r5.indexOf(x) >= 0 ? r5.indexOf(x) + 1 : null, rs: r1(x.rs), d1: r1(x.d1), m1: r1(x.m1), lead: x.lead }));

/* 12) 내보내기 */
const counts = MKTS.map((mk, m) => Object.fromEntries(PK.map((k, j) => [k, live.filter((s) => s.m === m && s.hits.get(today(s)) && s.hits.get(today(s)).b & (1 << j)).length])));
const FIELDS = ['code', 'name', 'm', 'sec', 'c', 'pct', 'val', 'cap', 'rs', 'rs5', 'score', 'mm', 'cs', 'csk', 'p', 'y', 'epsQ', 'epsA', 'esrc', 'src'];
const stocks = live.map((s) => {
  const i = today(s), cs = s.cs, h = s.hits.get(i) || { b: 0, mm: 0 }, y = s.hits.get(i - 1);
  let score = null; try { if (s.I && cs.length >= 130) score = KS.techScore(cs, s.I, i).score; } catch { /* 자료 부족 */ }
  const fresh = cs[i].t === asOfT;
  return [s.code, s.name, s.m, secOf.has(s.code) ? secOf.get(s.code) : -1, cs[i].c, i >= 1 ? r1((cs[i].c / cs[i - 1].c - 1) * 100) : null, fresh && s.val != null ? Math.round(s.val / 100) : null, s.cap, s.rs.get(i) ?? null, s.rs.get(i - 5) ?? null, score, h.mm, s.cz ? s.cz.pass : null, s.cz ? s.cz.known : null, h.b, y ? y.b : null,
    s.eps ? (s.eps.qTurn ? 'T' : s.eps.q) : null, s.eps ? (s.eps.aTurn ? 'T' : s.eps.a) : null, s.epsSrc || null, s.src || null];
});
const out = {
  v: 1, asOf, status: marketStatus, builtAt: new Date().toISOString(), took: Math.round((Date.now() - t0) / 1000),
  note: '네이버 증권(비공식) 일봉으로 계산한 공부용 결과. 매매 권유가 아님.',
  presets: PLIST, mm: LEAD.MM, csNames: LEAD.CS, markets: MKTS, fields: FIELDS,
  counts, weather, breadth, sectors: sectors, secNames: secs.map((x) => x.name), scoreboard, checks, sources: { candles: '네이버 증권', fallback: SRC.yahoo + SRC.yahooIdx, eps: DART ? (corpMap ? 'OpenDART+네이버' : '네이버(OpenDART 실패)') : '네이버', dart: SRC.dart, keys: { dart: !!DART, krx: !!KRXK, datagokr: !!DGK } }, sbFrom: ymd(new Date(dates[0][0])), hz: HZ,
  stocks,
};
fs.mkdirSync(new URL('data/', root), { recursive: true });
const text = JSON.stringify(out);
fs.writeFileSync(OUT, text);
log('data/daily.json', (text.length / 1024).toFixed(0), 'KB ·', stocks.length, '종목 · 기준일', asOf);
