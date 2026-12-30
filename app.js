/* 한국 주식 스캐너 — 코스피·코스닥 전용 (공부용, 자동 주문 없음)
 * 화면: 📊 스캐너 · ⭐ 관심 · 📈 분석(view-stock.js) · 📰 시장·뉴스 · 🧪 백테스트(view-bt.js) · 🧮 도구
 * 시세: 네이버 증권(비공식) — 웹 앱에서 바로 부르면 막혀서(CORS) 내 구글 Apps Script 중계(relay/Code.gs)를 거친다. 키 없음.
 * 정규장 값: 네이버 일봉에 섞인 저녁장(16~20시) 값은 받자마자 걷어 낸다(REGD + reg.js, 자료 data/reg-연월.json)
 * 계산: signal.js(지표·점수·분할 계획·조건검색) · zones.js(검토 구간) · levels.js(매물대) · strategies.js·backtest.js(백테스트)
 */
'use strict';

const APP_VERSION = '1.5.0';
const DEFAULT_RELAY = 'https://script.google.com/macros/s/AKfycbxrf7qnRQg1GLyMW9zk_jSWHM_3GIXLOBvT3NaUZT6Tk8cNqQmxBeSZzbP1kBj2vjKd/exec'; // 배포한 중계 주소(키 없음, 공개돼도 정해 둔 네이버 시세만 돌려줌)

/* ───────── 저장(IndexedDB 키-값) ───────── */
const KV = (() => {
  let dbp = null;
  const tmp = new Map(); // 저장이 막힌 폰(용량 부족 등)에서는 앱을 닫을 때까지만 기억 — 단추가 멈추지 않게
  const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('ksdb', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction('kv', mode); const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }); };
  return { get: async (k, def) => { if (tmp.has(k)) return tmp.get(k); try { const v = await tx('readonly', (s) => s.get(k)); return v === undefined ? def : v; } catch { return def; } }, set: async (k, v) => { try { await tx('readwrite', (s) => s.put(v, k)); tmp.delete(k); } catch { tmp.set(k, v); } } };
})();

/* ───────── 도우미 ───────── */
const $ = (s, el = document) => el.querySelector(s);
const view = () => $('#view');
let viewGen = 0;
const takeView = () => { const g = ++viewGen; return () => g === viewGen; }; // 늦게 끝난 화면이 새 화면을 덮지 않게
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = (x) => (x == null || !Number.isFinite(x) ? '-' : Math.round(x).toLocaleString('ko-KR'));
const wonT = (x) => (x == null || !Number.isFinite(x) ? '-' : Math.abs(x) >= 1e8 ? (x / 1e8).toFixed(Math.abs(x) >= 1e10 ? 0 : 1) + '억 원' : Math.abs(x) >= 1e4 ? Math.round(x / 1e4).toLocaleString('ko-KR') + '만 원' : Math.round(x).toLocaleString('ko-KR') + '원');
const pct = (x, d = 2) => (x == null || !Number.isFinite(x) ? '-' : `${x > 0 ? '+' : ''}${x.toFixed(d)}%`);
const updn = (x) => (x > 0 ? 'up' : x < 0 ? 'dn' : '');
const kDate = (t) => new Date(t).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
const kDateY = (t) => { const d = new Date(t + 9 * 3600e3); return `${String(d.getUTCFullYear()).slice(2)}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`; };
const kTime = (t) => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const ymd = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2600); }
function setTitle(t, back) { $('#title').textContent = t; $('#backBtn').hidden = !back; }
const loading = (t) => `<div class="empty"><div class="spin"></div>${esc(t || '불러오는 중…')}</div>`;
const errBox = (e, retry) => `<div class="card errbox">⚠️ ${esc(e.message || e)}${retry ? '<br><button class="btn small" type="button" onclick="render()">다시 시도</button>' : ''}</div>`;
const scoreDot = (s, big) => { const g = KS.grade(s); return `<span class="sdot ${g.cls}${big ? ' big' : ''}" title="${esc(g.g)}">${s}</span>`; };
// 점수 한마디(좋다/나쁘다): 75↑ 아주 좋음 · 60↑ 좋음 · 45↑ 보통 · 30↑ 나쁨 · 그 아래 아주 나쁨 (KS.grade 구간과 같음)
const scoreWord = (s) => (s >= 75 ? ['아주 좋음', 'g-strong'] : s >= 60 ? ['좋음', 'g-good'] : s >= 45 ? ['보통', 'g-mid'] : s >= 30 ? ['나쁨', 'g-weak'] : ['아주 나쁨', 'g-bad']);
const scoreCell = (s) => (s == null || !Number.isFinite(s) ? '<span class="scell"><span class="sdot">-</span><span class="sword">계산 안 됨</span></span>' : `<span class="scell">${scoreDot(s)}<span class="sword ${scoreWord(s)[1]}">${scoreWord(s)[0]}</span></span>`);
const SCORE_HELP = `<details class="scorehelp"><summary>❓ 점수 읽는 법 (동그라미 숫자)</summary><div>
  <div class="shrow"><span class="sword g-strong">아주 좋음</span> <b>75점 이상</b> — 추세·거래량·위치 등 좋은 조건이 대부분 맞음. 차트 흐름이 가장 강한 쪽</div>
  <div class="shrow"><span class="sword g-good">좋음</span> <b>60~74점</b> — 좋은 조건이 나쁜 조건보다 많음. 지켜볼 만한 쪽</div>
  <div class="shrow"><span class="sword g-mid">보통</span> <b>45~59점</b> — 좋고 나쁜 조건이 섞임. 방향이 아직 뚜렷하지 않음</div>
  <div class="shrow"><span class="sword g-weak">나쁨</span> <b>30~44점</b> — 불리한 조건이 더 많음. 서두를 이유가 적은 쪽</div>
  <div class="shrow"><span class="sword g-bad">아주 나쁨</span> <b>30점 아래</b> — 하락 추세·위험 신호가 많음. 조심할 쪽</div>
  <div class="muted" style="margin-top:6px">점수 = 추세 25 + 모멘텀 20 + 거래량 15 + 위치 20 + 위험 20 = 100점 만점. 일봉 차트 조건을 규칙으로 센 값이라 <b>"지금 차트 상태가 좋다/나쁘다"</b>는 뜻이지, 오른다·내린다는 보장이 아닙니다.<br>
  <b>RS</b>(전 종목 모드): 같은 시장 종목 중 최근 1년 강도 순위. 90↑ 시장을 이끄는 종목 · 70↑ 강함 · 30↓ 약함.<br><b>미너비니 n/8</b>: 상승 추세 확인표 8가지 중 맞는 개수(8/8이면 모두 통과). <b>정리 점검</b>(빨간 표시): 이미 갖고 있다면 이익 실현·손절을 점검할 신호가 많다는 뜻.</div></div></details>`;
const LEGAL = '<div class="legal">규칙으로 계산한 결과입니다(공부용). 매매 권유가 아니며 자동 주문은 없습니다. 시세: 네이버 증권(비공식, 지연·오류 가능).</div>';

/* ───────── 시세 중계(내 구글 Apps Script) ───────── */
const memo = new Map();
async function relayUrl() { const u = (await KV.get('relay', '')) || DEFAULT_RELAY; return u.trim(); }
async function api(a, params, ttl = 60e3) {
  const url = await relayUrl();
  if (!url) throw new Error('🧮 도구 → ⚙️ 시세 중계 주소를 먼저 넣어 주세요(설치 방법도 거기 있어요)');
  const q = new URLSearchParams({ a, ...(params || {}) }).toString(), key = q;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.d;
  let r; try { r = await fetch(`${url}${url.includes('?') ? '&' : '?'}${q}`); } catch { throw new Error('시세 중계에 연결하지 못했습니다(인터넷·중계 주소 확인)'); }
  if (r.status === 429 || r.status >= 500) throw new Error('시세 중계가 잠깐 답을 못 합니다(응답 ' + r.status + ') — 잠시 뒤 다시 해 주세요');
  let d; try { d = JSON.parse(await r.text()); } catch { throw new Error('중계 응답을 읽지 못했습니다 — 잠시 뒤 다시 해 주세요(계속 이러면 중계 배포 설정이 "모든 사용자"인지 확인)'); }
  if (!d.ok) throw new Error(d.error || '시세를 못 받았습니다');
  if (a !== 'multi' || Object.values(d.data || {}).every((x) => Array.isArray(x))) memo.set(key, { t: Date.now(), d }); // 일부 종목을 못 받은 묶음은 기억하지 않음(다시 누르면 새로 받게)
  return d;
}
const toCs = (a) => (Array.isArray(a) ? a : []).map((k) => ({ t: k[0], o: k[1], h: k[2], l: k[3], c: k[4], v: k[5] }));
async function daily(code, years) {
  const from = years ? ymd(new Date(Date.now() - (years * 365 + 200) * 86400e3)) : '';
  const d = await api('candles', { code, tf: 'day', ...(from ? { from } : {}) }, 5 * 60e3);
  const r = (await REGD.fix({ [code]: toCs(d.cs) }))[code];
  r.cs.reg = { un: r.un, drop: r.drop }; // 못 맞춘 날(화면 안내용)
  return r.cs;
}

/* ───────── 정규장 값으로 맞추기(reg.js) — 받은 일봉에서 저녁장(16~20시) 값을 걷어 낸다 ───────── */
const REGD = (() => {
  const mem = new Map(); let wait = 0;
  // data/reg-연월.json: 매일 계산이 올려 둔 정규장 값. 아직 없는 달(달이 막 바뀜)은 null, 못 받으면 { err }
  function file(m, now) {
    const hit = mem.get(m), old = hit && m < REG.ymd(hit.at - 40 * 86400e3).slice(0, 6); // 다 끝난 지난달 파일은 바뀌지 않으므로 앱을 닫을 때까지 다시 안 받음
    if (hit && (old || now - hit.at < 10 * 60e3)) return hit.p;
    const p = fetch(`data/reg-${m}.json`, { cache: 'no-cache' }).then((r) => { if (r.status === 404) return null; if (!r.ok) throw new Error('응답 ' + r.status); return r.json(); })
      .catch((e) => { mem.delete(m); return { err: e.message || '연결 안 됨' }; });
    mem.set(m, { at: now, p }); return p;
  }
  /* {코드: 봉} → {코드: {cs: 맞춘 봉, un: 정규장 값을 모르는 날들, drop: 몰라서 뺀 마지막 날}} */
  async function fix(map) {
    const now = Date.now(), codes = Object.keys(map), out = {}; if (!codes.length) return out;
    const eve = (cs) => cs.filter((b) => REG.mixed(b.t, now)).map((b) => REG.ymd(b.t));
    const first = Math.min(...codes.map((c) => (map[c].length ? map[c][0].t : now)));
    const files = await Promise.all(REG.months(first, now).map((m) => file(m, now))), none = !files.some((f) => f && f.s), tok = REG.book(files);
    const week = REG.ymd(now - 7 * 86400e3), ask = []; let from = '99999999';
    for (const c of codes) {
      const t = tok(c);
      if (!t) { out[c] = { cs: map[c], un: none ? eve(map[c]) : [], drop: '' }; continue; } // 파일에 없는 종목 = ETF·ETN·지수(저녁장 없음)
      const r = out[c] = REG.fix(map[c], t, null, now), q = (r.drop ? [r.drop] : r.un).filter((d) => d >= week);
      if (q.length) { ask.push(c); if (q[0] < from) from = q[0]; }
    }
    // 최근 며칠이 아직 파일에 없으면(그날 저녁, 밤 계산이 늦은 날) 중계에 그날 정규장 값을 물어본다(중계 v16부터)
    if (ask.length && now > wait) {
      try {
        const e = (await api('reg', { codes: ask.join(','), from }, 10 * 60e3)).data; ask.forEach((c) => { if (e[c]) out[c] = REG.fix(map[c], tok(c), e[c], now); });
        if (ask.some((c) => out[c].drop || out[c].un.some((d) => d >= week))) for (const k of [...memo.keys()]) if (k.startsWith('a=reg&')) memo.delete(k); // 아직 못 맞춘 종목이 있으면 그 답은 기억하지 않음(다시 열면 새로 물음)
      }
      catch { wait = now + 10 * 60e3; } // 옛 중계는 이 요청을 모른다 → 10분 동안 다시 묻지 않음
    }
    return out;
  }
  // 못 맞춘 날이 있을 때만 보이는 안내(여러 종목이면 하나로)
  function note(list) {
    const k = (d) => `${+d.slice(4, 6)}/${+d.slice(6)}`, L = list.filter(Boolean), dr = L.filter((r) => r.drop), un = L.filter((r) => r.un.length);
    const a = []; if (dr.length) a.push(`${k(dr[0].drop)} 정규장 종가를 아직 못 받아${dr.length < L.length ? ` ${dr.length}종목은` : ''} 그 전 거래일까지로 계산했습니다(보통 밤에 올라옵니다)`);
    if (un.length) { const n = Math.max(...un.map((r) => r.un.length)); a.push(`정규장 값을 모르는 날이 ${n}일 있어${un.length < L.length ? ` ${un.length}종목은` : ''} 그날은 저녁장(16~20시) 값이 섞여 있습니다`); }
    return a.join(' · ');
  }
  return { fix, note };
})();
// 정규장이 열려 있나 — 네이버의 OPEN은 저녁장(16~20시)에도 나오므로 시각도 본다
const inSession = (status) => status === 'OPEN' && !REG.phase(Date.now()).done;

const barsOf = (data) => Object.fromEntries(Object.entries(data || {}).filter(([, a]) => Array.isArray(a)).map(([c, a]) => [c, toCs(a)])); // 묶음 답 → {코드: 봉}

/* ───────── 라우터 ───────── */
const routes = [
  [/^#\/?$/, 'scan', () => viewScan()],
  [/^#\/w$/, 'watch', () => viewWatch()],
  [/^#\/c\/([0-9A-Z]{6})(?:\/(\w+))?$/, 'chart', (m) => viewStock(m[1], m[2])],
  [/^#\/n$/, 'news', () => viewNews()],
  [/^#\/bt(?:\/([0-9A-Z]{6}))?$/, 'bt', (m) => viewBt(m[1])],
  [/^#\/t$/, 'tools', () => viewTools()],
  [/^#\/t\/calc(?:\/([0-9A-Z]{6}))?$/, 'tools', (m) => viewTools(m[1] || '', true)],
];
async function render() {
  const h = (location.hash || '#/').split('?')[0];
  for (const [re, tab, fn] of routes) {
    const m = h.match(re);
    if (m) {
      document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
      if (tab === 'chart') { const last = m[1]; KV.set('lastCode', last); $('.tabs a[data-tab=chart]').href = '#/c/' + last; }
      let g; try { const p = fn(m); g = viewGen; await p; } catch (e) { console.error(e); if (g === viewGen) view().innerHTML = errBox(e, true); } // 떠난 화면의 늦은 실패가 새 화면을 덮지 않게
      return;
    }
  }
  location.hash = '#/';
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
// 실시간: 화면에 보이는 가격 칸(data-lp)만 20초마다 중계 'quote' 한 번으로 새로 바꿈. 장 시간(평일 8~20시, NXT 포함) 밖에는 쉼(중계 한도 아끼기)
setInterval(async () => {
  const els = [...document.querySelectorAll('[data-lp]')], now = new Date(), h = now.getHours();
  if (!els.length || document.visibilityState !== 'visible' || now.getDay() % 6 === 0 || h < 8 || h >= 20) return;
  let d; try { d = await api('quote', { codes: [...new Set(els.map((e) => e.dataset.lp))].slice(0, 50).join(',') }, 15e3); } catch { return; }
  const Q = {}; (d.items || []).forEach((x) => { if (x.price > 0) Q[x.code] = x; });
  els.forEach((el) => {
    const x = Q[el.dataset.lp]; if (!x) return;
    if (el.dataset.k === 'p') { el.textContent = won(x.price); return; }
    el.className = updn(x.pct);
    el.textContent = el.dataset.k === 'c2' ? (x.chg != null ? (x.chg > 0 ? '▲' : x.chg < 0 ? '▼' : '') + won(Math.abs(x.chg)) : '') + ' ' + pct(x.pct) : pct(x.pct);
  });
}, 20e3);
$('#backBtn').addEventListener('click', () => (history.length > 1 ? history.back() : (location.hash = '#/')));

/* ═════════ 📊 스캐너 ═════════ */
const SORTS = [['quantTop', '거래량 상위'], ['marketValue', '시가총액'], ['up', '상승률'], ['down', '하락률'], ['searchTop', '많이 찾는']];
let lastScan = null, scanGen = 0;
const scanKey = (S) => JSON.stringify([S.mkt, S.sort, S.noEtf, S.minVal]);
async function viewScan() {
  setTitle('한국 주식 스캐너');
  const live = takeView();
  const S = Object.assign({ src: 'live', mkt: 'KOSPI', sort: 'quantTop', noEtf: true, minVal: true, conds: [], mode: 'or', n: 40, dm: 'ALL', dsort: 'rs', dconds: [], dn: 60 }, await KV.get('scanOpt', {}));
  const chip = (on, attr, label) => `<button class="chip${on ? ' on' : ''}" type="button" ${attr}>${label}</button>`;
  const srcChips = `<div class="chips srcchips">${chip(S.src === 'daily', 'data-src="daily"', '📅 전 종목 (매일 계산)')}${chip(S.src !== 'daily', 'data-src="live"', '⚡ 지금 (순위 상위)')}</div>`;
  if (S.src === 'daily') { // 전 종목 모드: 매일 장 마감 뒤 계산해 둔 data/daily.json (daily.js)
    view().innerHTML = `<div id="sc_mk"></div>${srcChips}<div id="sc_daily"></div>${LEGAL}`;
    view().querySelectorAll('[data-src]').forEach((b) => (b.onclick = async () => { S.src = b.dataset.src; await KV.set('scanOpt', S); viewScan(); }));
    getMarket().then(({ d }) => { if (live() && $('#sc_mk')) $('#sc_mk').innerHTML = MK.strip(d); }).catch(() => {});
    DAILY.scan($('#sc_daily'), S, async (fn) => { await KV.set('scanOpt', S); if (live()) fn(); });
    return;
  }
  view().innerHTML = `<div id="sc_mk"></div>${srcChips}
    <div class="card"><div class="chips">${['KOSPI', 'KOSDAQ'].map((m) => chip(S.mkt === m, `data-mkt="${m}"`, m === 'KOSPI' ? '코스피' : '코스닥')).join('')}</div>
      <div class="chips">${SORTS.map(([k, n]) => chip(S.sort === k, `data-sort="${k}"`, n)).join('')}</div>
      <div class="chips">${chip(S.noEtf, 'data-tg="noEtf"', 'ETF·ETN 빼기')}${chip(S.minVal, 'data-tg="minVal"', '거래대금 30억 미만 빼기')}</div>
      <div class="muted" style="font-size:13px;margin:4px 0">조건검색 (고르면 맞는 종목만 · 안 고르면 전부 점수순)</div>
      <div class="chips wrapchips">${Object.entries(KS.PRESETS).map(([k, p]) => chip(S.conds.includes(k), `data-cond="${k}"`, esc(p.name))).join('')}</div>
      <div id="sc_cntnote" class="muted" style="font-size:11px;margin:-2px 0 4px"></div>
      ${S.conds.length > 1 ? `<div class="chips">${chip(S.mode === 'or', 'data-mode="or"', '하나라도 맞으면')}${chip(S.mode === 'and', 'data-mode="and"', '모두 맞아야')}</div>` : ''}
      <button class="btn primary block" id="sc_go" type="button">🔍 스캔 (상위 ${S.n}종목 일봉 계산)</button></div>
    <div id="sc_out">${lastScan && lastScan.key === JSON.stringify([S.mkt, S.sort, S.noEtf, S.minVal]) ? '' : '<div class="empty">🔍 스캔을 누르면 목록 종목의 일봉으로 진입 점수와 조건을 계산합니다.</div>'}</div>${LEGAL}`;
  const save = async () => { await KV.set('scanOpt', S); viewScan(); };
  view().querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => { S.src = b.dataset.src; save(); }));
  DAILY.fillChipCounts(view(), S.mkt, live); // 조건 옆에 '어제 장 마감 전 종목 중 맞는 수'
  view().querySelectorAll('[data-mkt]').forEach((b) => (b.onclick = () => { S.mkt = b.dataset.mkt; save(); }));
  view().querySelectorAll('[data-sort]').forEach((b) => (b.onclick = () => { S.sort = b.dataset.sort; save(); }));
  view().querySelectorAll('[data-tg]').forEach((b) => (b.onclick = () => { S[b.dataset.tg] = !S[b.dataset.tg]; save(); }));
  view().querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { S.mode = b.dataset.mode; save(); }));
  view().querySelectorAll('[data-cond]').forEach((b) => (b.onclick = () => { const k = b.dataset.cond; S.conds = S.conds.includes(k) ? S.conds.filter((x) => x !== k) : [...S.conds, k]; KV.set('scanOpt', S); b.classList.toggle('on'); if (lastScan && lastScan.key === scanKey(S)) drawScan(S); }));
  $('#sc_go').onclick = () => runScan(S, live);
  getMarket().then(({ d }) => { if (live() && $('#sc_mk')) $('#sc_mk').innerHTML = MK.strip(d); }).catch(() => {}); // 실패해도 스캐너는 그대로
  if (lastScan && lastScan.key === JSON.stringify([S.mkt, S.sort, S.noEtf, S.minVal])) drawScan(S);
}
async function runScan(S, live) {
  const out = $('#sc_out'), key = scanKey(S), g = ++scanGen, on = live; out.innerHTML = loading('순위 목록을 받는 중…');
  live = () => on() && g === scanGen; // 다시 누르면 앞 스캔의 늦은 답·실패는 버림
  const retry = window.netRetry = () => (on() ? runScan(S, on) : render());
  try {
    // ETF가 많이 섞인 목록(거래량 상위 등)은 거르고 나면 모자라서 다음 쪽(100개씩, 최대 3쪽)까지 받음
    let items = [], r = null; const dropped = { etf: 0, val: 0 };
    for (let page = 1; page <= 3 && items.length < S.n; page++) {
      r = await api('rank', { sort: S.sort, mkt: S.mkt, size: 100, page }, 60e3);
      let got = r.items.filter((x) => x.trade !== 'HALT' && x.trade !== 'SUSPENSION' && x.price > 0);
      if (S.noEtf) got = got.filter((x) => { const k = x.type === 'stock'; if (!k) dropped.etf++; return k; });
      if (S.minVal) got = got.filter((x) => { const k = (x.valM || 0) >= 3000; if (!k) dropped.val++; return k; });
      items = items.concat(got.filter((x) => !items.some((y) => y.code === x.code)));
      if (r.items.length < 100) break;
    }
    items = items.slice(0, S.n);
    if (!live()) return;
    out.innerHTML = loading(`${items.length}종목 일봉을 받아 계산하는 중… (처음엔 20~30초)`);
    const d = await api('multi', { codes: items.map((x) => x.code).join(','), days: 330 }, 10 * 60e3);
    const R = await REGD.fix(barsOf(d.data));
    const rows = items.map((x) => {
      const cs = R[x.code] ? R[x.code].cs : [];
      if (cs.length < 130) return { ...x, err: '일봉 부족' };
      const I = KS.ind(cs), i = cs.length - 1, s = KS.techScore(cs, I, i);
      return { ...x, score: s.score, parts: s.parts, conds: KS.matches(cs, I), sell: KS.sellScore(cs, I).score, rsi: I.rsi[i], vr: I.v20[i] ? cs[i].v / I.v20[i] : null };
    });
    lastScan = { key, at: Date.now(), rows, dropped, open: inSession(r.status), note: REGD.note(Object.values(R)) };
    if (live()) drawScan(S);
  } catch (e) { if (live()) out.innerHTML = errBox(e); }
  finally { if (window.netRetry === retry) window.netRetry = null; } // 다른 화면이 넣은 것은 지우지 않음
}
function drawScan(S) {
  const out = $('#sc_out'); if (!out || !lastScan) return;
  let rows = lastScan.rows.filter((x) => !x.err);
  if (S.conds.length) rows = rows.filter((x) => (S.mode === 'and' ? S.conds.every((c) => x.conds.includes(c)) : S.conds.some((c) => x.conds.includes(c))));
  rows.sort((a, b) => b.score - a.score);
  const D = lastScan.dropped;
  out.innerHTML = `${SCORE_HELP}<div class="muted" style="font-size:12px;margin:0 2px 6px">${kTime(lastScan.at)} 계산 · ${lastScan.open ? '장중(마지막 봉은 진행 중)' : '정규장 종가 기준'} · ${rows.length}종목 표시${D.etf ? ` · ETF ${D.etf}개 뺌` : ''}${D.val ? ` · 거래대금 작은 ${D.val}개 뺌` : ''}${lastScan.note ? `<br>⚠️ ${esc(lastScan.note)}` : ''}</div>
    ${rows.map((x) => `<a class="item scrowk" href="#/c/${x.code}">
      <div class="row spread"><div class="row" style="gap:10px;min-width:0">${scoreCell(x.score)}<div style="min-width:0"><div class="t ellip">${esc(x.name)} <span class="muted" style="font-size:12px">${x.code}</span></div>
        <div class="muted" style="font-size:12px">거래대금 ${esc(x.valText || '-')}${x.vr ? ` · 거래량 ${x.vr.toFixed(1)}배` : ''}${x.rsi != null ? ` · RSI ${x.rsi.toFixed(0)}` : ''}</div></div></div>
        <div style="text-align:right;flex:none"><b data-lp="${x.code}" data-k="p">${won(x.price)}</b><div data-lp="${x.code}" data-k="c" class="${updn(x.pct)}" style="font-size:13px;font-weight:700">${pct(x.pct)}</div></div></div>
      ${x.conds.length || x.sell >= 50 ? `<div class="chips" style="margin:6px 0 0;padding:0;flex-wrap:wrap">${x.conds.map((c) => `<span class="cbadge${S.conds.includes(c) ? ' hit' : ''}">${esc(KS.PRESETS[c].name)}</span>`).join('')}${x.sell >= 50 ? `<span class="cbadge warn">보유 중이면 정리 점검 ${x.sell}</span>` : ''}</div>` : ''}</a>`).join('') || '<div class="empty">조건에 맞는 종목이 없습니다. 조건을 줄이거나 다른 목록을 골라 보세요.</div>'}
    ${lastScan.rows.some((x) => x.err) ? `<div class="muted" style="font-size:12px">일봉을 못 받았거나 모자라 뺀 종목(신규 상장 등): ${lastScan.rows.filter((x) => x.err).map((x) => esc(x.name)).join(', ')}</div>` : ''}`;
}

/* ═════════ ⭐ 관심 ═════════ */
const DEF_WATCH = [{ code: '005930', name: '삼성전자' }, { code: '000660', name: 'SK하이닉스' }];
async function getWatch() { return await KV.get('watch', DEF_WATCH); }
async function viewWatch() {
  setTitle('관심 종목');
  const live = takeView();
  const W = await getWatch();
  view().innerHTML = `<div class="card"><div class="row"><input id="w_q" placeholder="종목 이름 또는 6자리 코드 (예: 삼성전자, 005930)" style="flex:1"><button class="btn primary" id="w_find" type="button">찾기</button></div>
      <div class="muted" style="font-size:12px;margin-top:4px">이름은 완전한 단어로 찾아야 잘 나옵니다(‘하이닉’ ✕ → ‘하이닉스’ ○)</div><div id="w_res"></div></div>
    <div id="w_list">${W.length ? loading('지금 가격과 점수를 계산하는 중…') : '<div class="empty">관심 종목이 없습니다. 위에서 찾아 추가하세요.</div>'}</div>${LEGAL}`;
  let findN = 0;
  const find = async () => {
    const q = $('#w_q').value.trim(); if (!q) return;
    const n = ++findN; // 먼저 찾은 말의 늦은 답이 나중 것을 덮지 않게
    const box = $('#w_res'); box.innerHTML = loading('찾는 중…');
    try {
      const items = /^\d{6}$/.test(q) ? [{ code: q, name: (await api('quote', { codes: q })).items[0]?.name || q, mkt: '' }] : (await api('search', { q }, 3600e3)).items;
      if (n !== findN) return;
      box.innerHTML = items.length ? items.map((x) => `<div class="row spread srow"><a href="#/c/${x.code}">${esc(x.name)} <span class="muted">${x.code} ${esc(x.mkt || '')}</span></a><button class="btn small" data-add="${x.code}" data-name="${esc(x.name)}" type="button">⭐ 추가</button></div>`).join('') : '<div class="muted">찾은 종목이 없습니다.</div>';
      box.querySelectorAll('[data-add]').forEach((b) => (b.onclick = async () => { const w = await getWatch(); if (!w.some((x) => x.code === b.dataset.add)) { w.push({ code: b.dataset.add, name: b.dataset.name }); await KV.set('watch', w); syncAlerts(true); } toast('관심에 추가했습니다'); viewWatch(); }));
    } catch (e) { if (n === findN) box.innerHTML = errBox(e); }
  };
  $('#w_find').onclick = find; $('#w_q').onkeydown = (e) => { if (e.key === 'Enter') find(); };
  if (!W.length) return;
  try {
    const [q, m] = await Promise.all([api('quote', { codes: W.map((x) => x.code).join(',') }, 20e3), api('multi', { codes: W.map((x) => x.code).join(','), days: 330 }, 10 * 60e3)]);
    if (!live()) return;
    const R = await REGD.fix(barsOf(m.data)), note = REGD.note(Object.values(R)); if (!live()) return;
    const qs = new Map(q.items.map((x) => [x.code, x]));
    $('#w_list').innerHTML = (note ? `<div class="muted" style="font-size:12px;margin:0 2px 6px">⚠️ ${esc(note)}</div>` : '') + W.map((w) => {
      const x = qs.get(w.code) || {}, cs = R[w.code] ? R[w.code].cs : [];
      let sc = null, cond = [], sell = null;
      if (cs.length >= 130) { const I = KS.ind(cs); sc = KS.techScore(cs, I, cs.length - 1).score; cond = KS.matches(cs, I); sell = KS.sellScore(cs, I).score; }
      return `<div class="item"><div class="row spread"><a class="row" style="gap:10px;min-width:0;color:inherit;text-decoration:none" href="#/c/${w.code}">${scoreCell(sc)}<div style="min-width:0"><div class="t ellip">${esc(x.name || w.name)}</div><div class="muted" style="font-size:12px">${w.code}${x.valText ? ' · 거래대금 ' + esc(x.valText) : ''}${sell != null && sell >= 50 ? ' · <b style="color:var(--red)">정리 점검 ' + sell + '</b>' : ''}</div></div></a>
        <div class="row" style="flex:none"><div style="text-align:right"><b data-lp="${w.code}" data-k="p">${won(x.price)}</b><div data-lp="${w.code}" data-k="c" class="${updn(x.pct)}" style="font-size:13px;font-weight:700">${pct(x.pct)}</div></div><button class="btn small" data-del="${w.code}" type="button" aria-label="빼기">✕</button></div></div>
        <div class="chips wbrow" data-wb="${w.code}"></div>
        <div class="dline" data-dl="${w.code}"></div>
        ${cond.length ? `<div class="chips" style="margin:6px 0 0;padding:0;flex-wrap:wrap">${cond.map((c) => `<span class="cbadge">${esc(KS.PRESETS[c].name)}</span>`).join('')}</div>` : ''}</div>`;
    }).join('');
    watchBadges(W, live); // 투자경고·공매도 과열 등(공시 기준)
    DAILY.watch($('#w_list')); // RS·미너비니·새로 걸림/빠짐·한 조건 모자람(매일 계산)
    view().querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { await KV.set('watch', (await getWatch()).filter((x) => x.code !== b.dataset.del)); syncAlerts(true); viewWatch(); }));
  } catch (e) { if (live()) $('#w_list').innerHTML = errBox(e, true); }
}

/* ═════════ 📰 시장·뉴스 ═════════ */
async function viewNews() {
  setTitle('시장·뉴스');
  const live = takeView();
  view().innerHTML = `<div id="n_daily">${loading('시장 날씨·시장폭·업종 순위를 받는 중…')}</div><div id="n_mk">${loading('시장 전체 정보를 받는 중…')}</div><div id="n_news"></div>${LEGAL}`;
  DAILY.market($('#n_daily')).catch(() => {}); // 매일 계산: 시장 날씨·시장폭·업종 순위·조건 성적표
  // 시장 카드와 뉴스는 따로 그림(하나가 실패해도 다른 하나는 보이게)
  (async () => {
    try {
      const [{ d, stale, err }, kp, kq] = await Promise.all([getMarket(), daily('KOSPI').catch(() => []), daily('KOSDAQ').catch(() => [])]);
      if (!live()) return;
      const host = $('#n_mk');
      host.innerHTML = (stale ? `<div class="card errbox" style="font-size:13px">⚠️ 새 정보를 못 받아 마지막으로 받은 내용을 보여 줍니다(${esc(err.message)})</div>` : '') + MK.card(d, kp, kq);
      MK.bindGroups(host);
      sectorHistory(d).then((days) => { if (!live()) return; host.insertAdjacentHTML('beforeend', sectorHistHtml(days)); MK.bindGroups(host); }).catch(() => {});
    } catch (e) { if (live()) $('#n_mk').innerHTML = errBox(e, true); }
  })();
  try {
    const nw = await api('mnews', { size: 20 }, 5 * 60e3);
    if (!live()) return;
    const news = (nw.news || []).slice(0, 20);
    $('#n_news').innerHTML = `<div class="card"><h2>📰 주요 뉴스</h2>${news.map((n) => `<a class="nrow" href="https://n.news.naver.com/mnews/article/${esc(n.officeId || n.oid)}/${esc(n.articleId || n.aid)}" target="_blank" rel="noopener"><div class="t">${esc(unent(n.title || n.titleFull || n.tit || ''))}</div>${n.subcontent ? `<div class="muted" style="font-size:12px;margin:2px 0">${esc(unent(n.subcontent).slice(0, 90))}…</div>` : ''}<div class="muted" style="font-size:12px">${esc(n.officeName || n.ohnm || '')} · ${esc(fmtNewsTime(n.datetime || n.dt))}</div></a>`).join('') || '<div class="muted">뉴스가 없습니다.</div>'}</div>`;
  } catch (e) { if (live()) $('#n_news').innerHTML = errBox(e, true); }
}
const unent = (s) => String(s ?? '').replace(/&(quot|amp|lt|gt|#39|apos);/g, (m, k) => ({ quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'", apos: "'" }[k])); // 네이버 제목은 이미 &quot; 등으로 되어 있음
const fmtNewsTime = (s) => (s && s.length >= 12 ? `${+s.slice(4, 6)}/${+s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}` : s || '');

/* ═════════ 🧮 도구 ═════════ */
async function viewTools(code, calcOnly) {
  setTitle('도구', !!calcOnly);
  const live = takeView();
  const url = await relayUrl(); if (!live()) return;
  view().innerHTML = `
    <div class="card" id="calc"><h2>🧪 모의 수익 계산기 (주식)</h2><div id="calcBody"></div></div>
    ${calcOnly ? '' : `
    <div class="card" id="t_alert"></div>
    <div class="card"><h2>⚙️ 시세 중계 주소</h2>
      <div class="muted" style="font-size:13px">내 구글 Apps Script 웹 앱 주소(…/exec). 키·비밀번호 없음.</div>
      <input id="t_url" value="${esc(url)}" placeholder="https://script.google.com/macros/s/…/exec" style="margin-top:6px">
      <div class="row" style="margin-top:6px"><button class="btn primary" id="t_save" type="button">💾 저장</button><button class="btn" id="t_ping" type="button">🔌 연결 확인</button></div><div id="t_msg" class="muted" style="margin-top:6px"></div>
      <details style="margin-top:10px"><summary><b>중계 설치 방법 (처음 한 번, 5분)</b></summary><ol class="steps">
        <li>PC에서 <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com 새 프로젝트</a> 열기</li>
        <li>아래 <b>📋 중계 코드 복사</b> → 편집기 내용을 지우고 붙여 넣기 → 저장</li>
        <li>배포 → 새 배포 → 유형 <b>웹 앱</b> → 실행: <b>나</b> · 액세스: <b>모든 사용자</b> → 배포(처음엔 권한 허용)</li>
        <li>나온 주소(…/exec)를 위 칸에 붙여 넣고 저장 → 연결 확인</li></ol>
        <button class="btn" id="t_code" type="button">📋 중계 코드 복사</button></details></div>
    <div class="card"><h2>📚 시세·데이터 출처 검토</h2><div class="md">${API_REVIEW}</div></div>
    <div class="card"><h2>ℹ️ 앱 정보</h2><div class="muted" style="font-size:13px;line-height:1.6">한국 주식 스캐너 v${APP_VERSION} · 백테스트 전략 ${esc(STRATS.VERSION)}<br>시세는 네이버 증권(비공식 주소)을 내 구글 스크립트가 대신 받아 옵니다. 네이버가 주소를 바꾸면 멈출 수 있습니다.<br>🕞 점수·차트·백테스트의 일봉은 <b>정규장(15:30 종가) 값</b>입니다. 2026년 9월 14일부터 네이버 일봉에 섞이는 저녁장(16~20시) 값은 걷어 냅니다. 화면 위의 큰 가격은 저녁장까지 포함한 지금 가격입니다.<br>📅 전 종목 계산(RS·미너비니·CANSLIM·시장 날씨·업종 순위·성적표)은 평일마다 깃허브가 자동으로 만들어 올립니다(보통 그날 밤~다음 날 새벽).<br>매도 세금(2026년): 코스피 0.20%(거래세 0.05%+농특세 0.15%) · 코스닥 0.20%. 수수료는 증권사마다 다름(기본 0.015%로 계산).<br>점수·가격대·계획은 정해 둔 규칙의 계산 결과이며 매매 권유가 아닙니다. 자동 주문 기능은 없습니다.</div>
      ${updButton(APP_VERSION)}</div>`}`;
  renderCalc($('#calcBody'), code);
  if ($('#t_alert')) renderAlertTools($('#t_alert'));
  if (calcOnly) return;
  $('#t_save').onclick = async () => { await KV.set('relay', $('#t_url').value.trim()); memo.clear(); toast('저장했습니다'); };
  $('#t_ping').onclick = async () => {
    await KV.set('relay', $('#t_url').value.trim()); memo.clear();
    const m = $('#t_msg'); m.textContent = '확인 중… (처음엔 10~20초)';
    try { const t0 = Date.now(); const d = await api('candles', { code: '005930', tf: 'day' }, 0); m.innerHTML = `✅ 연결됨 · 중계 v${d.v} · 삼성전자 일봉 ${d.cs.length}개 (${((Date.now() - t0) / 1000).toFixed(1)}초)`; }
    catch (e) { m.innerHTML = `<span style="color:var(--red)">❌ ${esc(e.message)}</span>`; }
  };
  $('#t_code').onclick = async () => { try { const r = await fetch('relay/Code.gs', { cache: 'no-cache' }); if (!r.ok) throw new Error('응답 ' + r.status); const t = await r.text(); await navigator.clipboard.writeText(t); toast('중계 코드를 복사했습니다'); } catch { toast('복사하지 못했습니다'); } };
}

const API_REVIEW = `
<p class="muted" style="font-size:12px">2026-12-31 검토 — 무료만 채택, 유료·계좌 필요·윈도우 전용은 뺌. 직접 접속 시험 결과 기준.</p>
<h4>✅ 지금 쓰는 것 (키 없음)</h4><ul>
<li><b>네이버 증권</b>(비공식) — 순위·지금 가격·일/주/월봉·분봉·수급·재무·뉴스·공시 전부. 앱·중계·매일 계산의 기본 출처.</li>
<li><b>야후 파이낸스</b>(비공식, 005930.KS / .KQ) — 네이버가 막히면 일봉을 대신 받는 <b>예비 출처</b>(매일 계산·중계 v11).</li>
<li><b>다음 증권</b>(비공식) — 정규장 값만 들어 있어, 네이버 10분봉으로 만든 정규장 값이 맞는지 매일 <b>전 종목 점검</b>하고 빈칸을 채우는 데 씀.</li></ul>
<h4>🔑 무료 키만 넣으면 자동으로 켜짐 (깃허브 저장소 Secrets)</h4><ul>
<li><b>OpenDART</b>(DART_API_KEY) — 개인은 가입 즉시 키, 하루 2만 회. 켜지면 CANSLIM 실적(EPS)을 네이버 대신 <b>공식 재무제표</b>로.</li>
<li><b>KRX Open API</b>(KRX_API_KEY) — 회원가입 후 API별 승인. 켜지면 그날 공식 종가로 교차 점검.</li>
<li><b>공공데이터포털 금융위 주식시세</b>(DATA_GO_KR_KEY) — 자동 승인, 하루 1만 회, 다음 영업일 13시 뒤 나옴. 켜지면 전날 공식 종가로 교차 점검(재배포 금지라 화면엔 안 씀).</li></ul>
<h4>⏸ 보류 (무료지만 증권 계좌·회원 정보 필요)</h4><ul>
<li><b>한국투자증권 KIS</b> — 계좌·앱키 필요. 연결 검토 끝남(중계에 넣는 방식).</li>
<li><b>키움 REST</b> — 계좌 + 호출하는 IP를 미리 등록(최대 10개) → 사실상 집 PC 전용.</li>
<li><b>LS증권 Open API</b> — 계좌 필요, 8080 포트.</li>
<li><b>pykrx</b> — 2025-12-27부터 KRX 로그인 필수(아이디·비밀번호, 3개월마다 비밀번호 변경) → 자동화가 자주 끊김. 전 종목 투자자별 순매수가 꼭 필요할 때만.</li></ul>
<h4>❌ 제외</h4><ul>
<li><b>FinanceDataReader 공개 캐시</b>(깃허브) — 장이 끝나기 전이나 저녁장 중간에 올라온 날이 있어(2026-09-14~11-30 중 23일) 종가 점검에 쓸 수 없음.</li>
<li><b>네이버 검색 API</b> — 2026-07-31부터 새 앱 등록 막힘, 2027-06-30 종료, 새 HUB는 "한시 무료" 후 유료 예정. 종목 뉴스는 지금 네이버 증권으로 이미 받음.</li>
<li><b>키움 OpenAPI+</b>·<b>대신 CYBOS Plus</b> — 윈도우 32비트·HTS 로그인 필요, 웹 앱에서 못 씀.</li>
<li><b>mojito</b> — 2024년 이후 관리 끊김. <b>FinanceDataReader 라이브러리</b> — 한국 일봉은 결국 네이버, 목록 기능 버그 많음.</li></ul>
<p class="muted">자세한 검토: 참고자료\\시세데이터-출처검토.md</p>`;

/* 모의 수익 계산기: 매수가·투자금(또는 수량)·익절/손절 → 손익·손익비·본전 승률·가격별 손익 */
async function renderCalc(host, code) {
  const C = Object.assign({ buy: 0, money: 10000000, qty: 0, tp: 10, sl: 5, fee: 0.015, tax: 0.2 }, await KV.get('calc', {}));
  if (code) C.buy = 0; // 지금 가격은 칸을 먼저 보여 준 뒤 채움(다른 종목 값이 남지 않게 비움)
  host.innerHTML = `<div class="calcintro"><span id="c_name">${code ? '⏳ 이 종목의 지금 가격을 받는 중… ' : ''}</span>매수가와 투자금(또는 주식 수)을 넣으면 익절·손절 때 실제로 남는 돈(수수료·세금 뺀 값)을 계산합니다.</div>
    <div class="calcgrid">
      <div><label>매수가(원)</label><input id="c_buy" type="number" inputmode="numeric" value="${C.buy || ''}"></div>
      <div><label>투자금(원) — 비우면 주식 수로</label><input id="c_money" type="number" inputmode="numeric" value="${C.money || ''}"></div>
      <div><label>주식 수(투자금이 있으면 자동)</label><input id="c_qty" type="number" inputmode="numeric" value="${C.qty || ''}"></div>
      <div><label>익절(%)</label><input id="c_tp" type="number" inputmode="decimal" step="0.1" value="${C.tp}"><div class="sim-chips">${[3, 5, 10, 15, 20].map((v) => `<button class="chip" type="button" data-tp="${v}">${v}%</button>`).join('')}</div></div>
      <div><label>손절(%)</label><input id="c_sl" type="number" inputmode="decimal" step="0.1" value="${C.sl}"><div class="sim-chips">${[2, 3, 5, 7, 10].map((v) => `<button class="chip" type="button" data-sl="${v}">${v}%</button>`).join('')}</div></div>
      <div><label>수수료(% · 사고팔 때 각각)</label><input id="c_fee" type="number" inputmode="decimal" step="0.001" value="${C.fee}"></div>
      <div><label>매도 세금(%)</label><input id="c_tax" type="number" inputmode="decimal" step="0.01" value="${C.tax}"><div class="hint">2026년 코스피·코스닥 0.20%, ETF는 0%</div></div>
    </div><div id="c_out" style="margin-top:10px"></div>`;
  const calc = () => {
    const g = (id) => Number($('#' + id).value) || 0;
    const buy = g('c_buy'), fee = g('c_fee') / 100, tax = g('c_tax') / 100, tp = g('c_tp'), sl = g('c_sl');
    let qty = g('c_qty'); const money = g('c_money');
    if (money > 0 && buy > 0) { qty = Math.floor(money / (buy * (1 + fee))); $('#c_qty').value = qty; }
    KV.set('calc', { buy, money, qty: money > 0 ? 0 : qty, tp, sl, fee: fee * 100, tax: tax * 100 });
    if (!(buy > 0 && qty > 0)) { $('#c_out').innerHTML = '<div class="muted">매수가와 투자금(또는 주식 수)을 넣어 주세요.</div>'; return; }
    const cost = qty * buy * (1 + fee);
    const pnlAt = (p) => qty * p * (1 - fee - tax) - cost;
    const tpP = KS.rnd(buy * (1 + tp / 100), 1), slP = KS.rnd(buy * (1 - sl / 100), -1), w = pnlAt(tpP), l = pnlAt(slP);
    const be = buy * (1 + fee) / (1 - fee - tax), beWin = w > 0 && l < 0 ? (-l / (w - l)) * 100 : null;
    $('#c_out').innerHTML = `<div class="calcsum"><b>${qty.toLocaleString('ko-KR')}주</b> · 실제 들어가는 돈 <b>${won(cost)}원</b><br>
      익절 ${won(tpP)}원에 팔면 <b class="up">${w >= 0 ? '+' : ''}${won(w)}원</b> (${pct((w / cost) * 100)})<br>
      손절 ${won(slP)}원에 팔면 <b class="dn">${won(l)}원</b> (${pct((l / cost) * 100)})<br>
      손익비 <b>${l < 0 ? (w / -l).toFixed(2) : '-'}</b> · 본전 가격 <b>${won(KS.rnd(be, 1))}원</b>(수수료·세금 포함) · 본전 승률 <b>${beWin != null ? beWin.toFixed(0) + '%' : '-'}</b><br>
      <span class="muted" style="font-size:12px">본전 승률: 이 익절·손절로 계속 거래할 때 손해 보지 않으려면 이길 확률이 이만큼은 돼야 한다는 뜻</span></div>
      <div class="tblwrap"><table class="calctbl"><tr><th>가격 변동</th><th style="text-align:right">가격</th><th style="text-align:right">손익</th></tr>
      ${[10, 7, 5, 3, 2, 1, 0, -1, -2, -3, -5, -7, -10].map((x) => { const p = KS.rnd(buy * (1 + x / 100), 0), v = pnlAt(p); return `<tr><th>${x > 0 ? '+' : ''}${x}%</th><td>${won(p)}</td><td class="${updn(v)}">${v >= 0 ? '+' : ''}${won(v)}</td></tr>`; }).join('')}</table></div>`;
  };
  host.querySelectorAll('input').forEach((el) => (el.oninput = calc));
  $('#c_money').addEventListener('input', () => { if (!$('#c_money').value) $('#c_qty').focus(); });
  host.querySelectorAll('[data-tp]').forEach((b) => (b.onclick = () => { $('#c_tp').value = b.dataset.tp; calc(); }));
  host.querySelectorAll('[data-sl]').forEach((b) => (b.onclick = () => { $('#c_sl').value = b.dataset.sl; calc(); }));
  if (!code) { calc(); return; }
  let q = null; try { q = (await api('quote', { codes: code }, 20e3)).items[0]; } catch { /* 아래에서 직접 넣으라고 알림 */ }
  if (!host.isConnected) return;
  const buy = $('#c_buy'), fill = q && q.price > 0 && !buy.value; // 기다리는 동안 직접 넣은 값은 그대로 둠
  if (fill) buy.value = q.price;
  $('#c_name').innerHTML = q && q.price > 0 ? `<b>${esc(q.name)}</b> ${fill ? '지금 가격을 넣었습니다.' : `지금 가격은 ${won(q.price)}원입니다.`} ` : '⚠️ 지금 가격을 못 받았습니다 — 매수가를 직접 넣어 주세요. ';
  calc();
}

/* ───────── 시작(다른 화면 파일까지 다 읽은 뒤) ───────── */
window.addEventListener('DOMContentLoaded', async () => {
  const last = await KV.get('lastCode', '005930'); $('.tabs a[data-tab=chart]').href = '#/c/' + last;
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
});
