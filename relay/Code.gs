/**
 * 한국 주식 스캐너 — 시세 중계 (Google Apps Script 웹 앱)
 *
 * 왜 필요한가: 네이버 증권 주소는 다른 사이트(웹 앱)에서 바로 부르면 막힌다(CORS 거부).
 * 구글 서버에서 대신 받아 앱에 넘겨 준다. 키·비밀번호는 필요 없고, 정해 둔 네이버 주소만 부른다(아무 주소나 대신 열지 않음).
 * 주의: 네이버 증권 주소는 공식 공개 API가 아니다. 언제든 바뀌거나 막힐 수 있다(그러면 앱에 '시세를 못 받음'이 뜬다).
 *
 * 배포: 배포 → 새 배포 → 유형 '웹 앱' → 실행: 나 → 액세스: 모든 사용자 → 나온 주소(…/exec)를 앱 ⚙️ 설정에 붙여 넣기.
 * 요청: GET …/exec?a=동작&…  응답: JSON { ok:true, … } 또는 { ok:false, error }
 */
const VERSION = 1;
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36';
const SORTS = ['marketValue', 'quantTop', 'up', 'down', 'priceTop', 'searchTop'];
const MKTS = ['KOSPI', 'KOSDAQ'];
const INDEX = ['KOSPI', 'KOSDAQ', 'KPI200'];

function doGet(e) {
  const p = (e && e.parameter) || {};
  let out;
  try { out = route_(p); out.ok = true; out.v = VERSION; }
  catch (err) { out = { ok: false, v: VERSION, error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route_(p) {
  switch (p.a) {
    case 'ping': return { at: new Date().toISOString() };
    case 'rank': return rank_(p);
    case 'quote': return quote_(p);
    case 'info': return { info: getJson_(`https://m.stock.naver.com/api/stock/${code_(p.code)}/integration`, 300) };
    case 'finance': return { finance: getJson_(`https://m.stock.naver.com/api/stock/${code_(p.code)}/finance/${p.kind === 'quarter' ? 'quarter' : 'annual'}`, 3600) };
    case 'trend': return { trend: getJson_(`https://m.stock.naver.com/api/stock/${code_(p.code)}/trend?pageSize=${int_(p.size, 20, 1, 60)}`, 300) };
    case 'news': return { news: getJson_(`https://m.stock.naver.com/api/news/stock/${code_(p.code)}?pageSize=${int_(p.size, 15, 1, 30)}&page=1`, 300) };
    case 'mnews': return { news: getJson_(`https://m.stock.naver.com/api/news/list?category=mainnews&pageSize=${int_(p.size, 15, 1, 30)}&page=1`, 300) };
    case 'search': return { items: (getJson_(`https://ac.stock.naver.com/ac?q=${encodeURIComponent(String(p.q || '').slice(0, 30))}&target=stock`, 3600).items || []).filter((x) => x.nationCode === 'KOR').slice(0, 15).map((x) => ({ code: x.code, name: x.name, mkt: x.typeName })) };
    case 'index': return { index: INDEX.map((k) => { try { return getJson_(`https://m.stock.naver.com/api/index/${k}/basic`, 60); } catch (e) { return { itemCode: k, error: String(e.message) }; } }) };
    case 'candles': return { code: p.code, tf: tf_(p.tf), cs: candles_(p.code, p.tf, p.from) };
    case 'minute': return { code: p.code, n: int_(p.n, 5, 1, 60), cs: minute_(p.code, int_(p.n, 5, 1, 60), int_(p.days, 5, 1, 10)) };
    case 'multi': return multi_(p);
    default: throw new Error('알 수 없는 요청: ' + p.a);
  }
}

/* ── 입력 검사(정해 둔 값만) ── */
function code_(c) { c = String(c || '').toUpperCase(); if (!/^[0-9A-Z]{6}$/.test(c)) throw new Error('종목코드가 6자리가 아닙니다'); return c; }
function int_(v, d, lo, hi) { const n = parseInt(v, 10); return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : d)); }
function tf_(t) { return ['day', 'week', 'month'].indexOf(t) >= 0 ? t : 'day'; }
function ymd_(d) { return Utilities.formatDate(d, 'Asia/Seoul', 'yyyyMMdd'); }

/* ── 받기 + 짧은 저장(같은 요청을 여러 번 하지 않게) ── */
function getText_(url, ttl) {
  const cache = CacheService.getScriptCache(), key = 'u' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, url));
  const hit = ttl ? cache.get(key) : null;
  if (hit) return hit;
  let r, last;
  for (let i = 0; i < 2; i++) { // 느리거나 잠깐 실패하면 한 번 더
    try { r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': UA, Referer: 'https://m.stock.naver.com/' } }); if (r.getResponseCode() === 200) break; last = '응답 ' + r.getResponseCode(); }
    catch (e) { last = String(e.message || e); }
    Utilities.sleep(700);
  }
  if (!r || r.getResponseCode() !== 200) throw new Error('네이버 시세를 못 받았습니다(' + last + ')');
  const t = r.getContentText('UTF-8');
  if (ttl && t.length < 95000) { try { cache.put(key, t, ttl); } catch (e) { /* 너무 크면 저장 안 함 */ } }
  return t;
}
function getJson_(url, ttl) { return JSON.parse(getText_(url, ttl)); }
const num_ = (s) => { const n = Number(String(s == null ? '' : s).replace(/[,+%]/g, '')); return Number.isFinite(n) ? n : null; };

/* ── 순위(거래량·시가총액·상승·하락 등) ── */
function rank_(p) {
  const sort = SORTS.indexOf(p.sort) >= 0 ? p.sort : 'quantTop', mkt = MKTS.indexOf(p.mkt) >= 0 ? p.mkt : 'KOSPI';
  const j = getJson_(`https://m.stock.naver.com/api/stocks/${sort}/${mkt}?page=${int_(p.page, 1, 1, 5)}&pageSize=${int_(p.size, 50, 5, 100)}`, 60);
  return { sort, mkt, status: j.marketStatus, items: (j.stocks || []).map(item_) };
}
function item_(s) {
  return { code: s.itemCode, name: s.stockName, type: s.stockEndType, price: num_(s.closePrice), chg: num_(s.compareToPreviousClosePrice), pct: num_(s.fluctuationsRatio),
    vol: num_(s.accumulatedTradingVolume), valM: num_(s.accumulatedTradingValue), valText: s.accumulatedTradingValueKrwHangeul || '', capE: num_(s.marketValue), capText: s.marketValueHangeul || '',
    trade: s.tradeStopType && s.tradeStopType.name, status: s.marketStatus };
}

/* ── 지금 가격(여러 종목 한 번에) ── */
function quote_(p) {
  const codes = String(p.codes || '').split(',').map((c) => c.trim()).filter(Boolean).slice(0, 40).map(code_);
  if (!codes.length) throw new Error('종목코드가 없습니다');
  const j = getJson_(`https://polling.finance.naver.com/api/realtime/domestic/stock/${codes.join(',')}`, 20);
  return { items: (j.datas || []).map((d) => ({ code: d.itemCode, name: d.stockName, price: num_(d.closePrice), chg: num_(d.compareToPreviousClosePrice), pct: num_(d.fluctuationsRatio),
    o: num_(d.openPrice), h: num_(d.highPrice), l: num_(d.lowPrice), vol: num_(d.accumulatedTradingVolume), valText: d.accumulatedTradingValue, status: d.marketStatus,
    trade: d.tradeStopType && d.tradeStopType.name })) };
}

/* ── 일·주·월봉: [[시작 ms, 시, 고, 저, 종, 거래량], …] 오래된 것부터 ── */
function candles_(code, tf, from) {
  const c = String(code || '').toUpperCase(), isIdx = INDEX.indexOf(c) >= 0;
  if (!isIdx) code_(c);
  tf = tf_(tf);
  const start = /^\d{8}$/.test(from || '') ? from : ymd_(new Date(Date.now() - (tf === 'day' ? 760 : tf === 'week' ? 2200 : 5500) * 86400000));
  const url = `https://api.stock.naver.com/chart/domestic/${isIdx ? 'index' : 'item'}/${c}/${tf}?startDateTime=${start}0000&endDateTime=${ymd_(new Date())}2359`;
  const a = JSON.parse(getText_(url, 300));
  return a.map((k) => { const d = k.localDate; return [Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) - 9 * 3600e3, k.openPrice, k.highPrice, k.lowPrice, k.closePrice, k.accumulatedTradingVolume]; })
    .filter((k) => k[1] > 0 && k[4] > 0);
}

/* ── 분봉: 1분봉을 받아 n분봉으로 묶어 보냄(정규장 09:00~15:30만, 시간외 제외) ── */
function minute_(code, n, days) {
  code_(code);
  const from = ymd_(new Date(Date.now() - (days + 4) * 86400000));
  const a = JSON.parse(getText_(`https://api.stock.naver.com/chart/domestic/item/${code}/minute?startDateTime=${from}0900&endDateTime=${ymd_(new Date())}1530`, 60));
  const out = []; let cur = null, prevVol = null, prevDay = '';
  for (const k of a) {
    const s = k.localDateTime, day = s.slice(0, 8), hh = +s.slice(8, 10), mm = +s.slice(10, 12);
    const mins = hh * 60 + mm;
    if (day !== prevDay) { prevVol = null; prevDay = day; }
    const cum = k.accumulatedTradingVolume, v = prevVol == null ? cum : Math.max(0, cum - prevVol); prevVol = cum; // 누적 거래량 → 1분 거래량
    if (mins < 540 || mins >= 930 || !(k.currentPrice > 0)) continue;
    const slot = Math.floor((mins - 540) / n) * n + 540;
    const t = Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8), Math.floor(slot / 60), slot % 60) - 9 * 3600e3;
    const o = k.openPrice || k.currentPrice, h = k.highPrice || k.currentPrice, l = k.lowPrice || k.currentPrice, c = k.currentPrice;
    if (!cur || cur[0] !== t) { cur = [t, o, h, l, c, v]; out.push(cur); }
    else { cur[2] = Math.max(cur[2], h); cur[3] = Math.min(cur[3], l); cur[4] = c; cur[5] += v; }
  }
  const keepFrom = Date.now() - days * 86400000 * 1.6;
  return out.filter((k) => k[0] >= keepFrom || out.length < 400);
}

/* ── 스캐너용: 여러 종목 일봉을 한 번에(동시에 받음) ── */
function multi_(p) {
  const codes = String(p.codes || '').split(',').map((c) => c.trim()).filter(Boolean).slice(0, 60).map(code_);
  const start = ymd_(new Date(Date.now() - int_(p.days, 200, 60, 400) * 86400000)), end = ymd_(new Date());
  const cache = CacheService.getScriptCache(), res = {}, need = [];
  codes.forEach((c) => { const hit = cache.get('m' + c + start); if (hit) res[c] = JSON.parse(hit); else need.push(c); });
  for (let i = 0; i < need.length; i += 20) {
    const part = need.slice(i, i + 20);
    const rs = UrlFetchApp.fetchAll(part.map((c) => ({ url: `https://api.stock.naver.com/chart/domestic/item/${c}/day?startDateTime=${start}0000&endDateTime=${end}2359`, muteHttpExceptions: true, headers: { 'User-Agent': UA } })));
    rs.forEach((r, k) => {
      const c = part[k];
      if (r.getResponseCode() !== 200) { res[c] = { error: '응답 ' + r.getResponseCode() }; return; }
      try {
        const cs = JSON.parse(r.getContentText('UTF-8')).map((x) => { const d = x.localDate; return [Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) - 9 * 3600e3, x.openPrice, x.highPrice, x.lowPrice, x.closePrice, x.accumulatedTradingVolume]; }).filter((x) => x[1] > 0);
        res[c] = cs;
        const s = JSON.stringify(cs); if (s.length < 95000) cache.put('m' + c + start, s, 600);
      } catch (e) { res[c] = { error: '읽기 실패' }; }
    });
  }
  return { days: int_(p.days, 200, 60, 400), data: res };
}

/** 편집기에서 실행해 보기: 로그에 삼성전자 일봉 수·지금 가격이 나오면 정상 */
function 연결확인() {
  Logger.log('일봉 ' + candles_('005930', 'day').length + '개');
  Logger.log(JSON.stringify(quote_({ codes: '005930' }).items[0]));
  Logger.log('거래량 상위 ' + rank_({ sort: 'quantTop', mkt: 'KOSPI', size: 5 }).items.map((x) => x.name).join(', '));
}
