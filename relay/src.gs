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
const VERSION = 16; // 16: 저녁장(16~20시) 값을 걷어 낸 정규장 값(reg)·장 마감 점수 알림도 정규장 종가로 · 15: 급등락 텔레그램·ntfy는 디스코드 실패 때만 · 14: 5분봉 ±1%만 · 13: 폰 알람 텔레그램 · 12: 급등락은 WEBHOOK_SPIKE 채널로(없으면 WEBHOOK) · 11: 네이버 일봉이 막히면 야후 일봉으로 대신 · 10: 전 종목 계산 자료로 관심 종목 새로 걸림·빠짐·한 조건 모자람 알림(하루 한 번) · 9: 폰 알람 앱(ntfy) 연결 · 2: 시장 전체(market)·업종/테마 종목(group) · 3: 호가·공시·알림(디스코드)·업종 기록 · 4: 알림준비를 맨 위로 · 5: 비트코인·나스닥 급등락 알림(1분) · 6: 급등락 기준 5분봉 ±1% · 7: 알림 소리는 '차트확인'만 · 8: 3분봉 ±0.5% 추가·새벽(0~6시) 조용
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36';
const SORTS = ['marketValue', 'quantTop', 'up', 'down', 'priceTop', 'searchTop'];
const MKTS = ['KOSPI', 'KOSDAQ'];
const INDEX = ['KOSPI', 'KOSDAQ', 'KPI200'];

/* ▶ 실행 버튼은 맨 위 함수를 실행합니다 — 알림 연결 때는 그대로 ▶ 실행만 누르면 됩니다 */
/** 처음 한 번 편집기에서 실행: 10분마다 알림 확인을 켜고, 앱에 넣을 '앱 키'를 만든다(실행 로그에 나옴). 오늘 업종 기록도 하나 남김 */
function 알림준비() {
  const P = PROPS();
  if (!P.getProperty('APP_KEY')) P.setProperty('APP_KEY', Utilities.getUuid().replace(/-/g, '').slice(0, 20));
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'alertRun').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('alertRun').timeBased().everyMinutes(10).create();
  try { sectorSnap_(kstNow_().ymd); } catch (e) { Logger.log('업종 기록 실패: ' + e.message); }
  Logger.log('✅ 알림 준비 끝. 앱 🧮 도구 → 🔔 알림 칸에 이 앱 키를 넣으세요: ' + P.getProperty('APP_KEY'));
}
/** 알림 끄기(10분 실행 멈춤) */
function 알림끄기() { ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'alertRun').forEach((t) => ScriptApp.deleteTrigger(t)); Logger.log('알림을 껐습니다'); }
/** 급등락 알림 켜기: 1분마다 비트코인·나스닥100 5분봉 ±1% 장대양봉·장대음봉 확인(06~24시) → 디스코드 @everyone(폰 울림). 시험 알림도 한 번 보냄 */
function 급등락준비() {
  const P = PROPS();
  if (!P.getProperty('WEBHOOK') && !P.getProperty('NTFY_TOPIC')) { Logger.log('❌ 디스코드 웹후크가 없습니다 — 한국 주식 앱 🧮 도구 → 🔔 디스코드 알림에서 웹후크를 먼저 저장하세요'); return; }
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'spikeRun').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('spikeRun').timeBased().everyMinutes(1).create();
  const ok = spikeSend_('🔔 **급등락 알림 시험** — 비트코인·나스닥100이 5분봉 ±1% 넘게(장대양봉·장대음봉) 움직이면 1분 안에 "차트확인"이 울립니다(한국 시간 06:00~23:59, 새벽엔 조용).');
  Logger.log((ok ? '✅ 시험 알림 보냄. ' : '⚠️ 시험 알림 실패. ') + '1분 확인 켜짐(spikeRun)');
}
/** 급등락 알림 끄기 */
function 급등락끄기() { ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'spikeRun').forEach((t) => ScriptApp.deleteTrigger(t)); Logger.log('급등락 알림을 껐습니다'); }
/** v13 폰 알람(텔레그램): 스크립트 속성 TELEGRAM_BOT_TOKEN(봇 토큰, 사용자가 직접 입력)·TELEGRAM_CHAT_ID(없으면 본인 채팅). 급등락 때 '🚨 차트확인' + 급등·급락 줄 */
function tgAlarm_(msg) {
  const P = PROPS(), tok = String(P.getProperty('TELEGRAM_BOT_TOKEN') || '').trim(), chat = String(P.getProperty('TELEGRAM_CHAT_ID') || '8272413772').trim();
  if (!tok) return false;
  try {
    const r = UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/sendMessage', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({ chat_id: chat, text: '🚨 차트확인\n' + String(msg).slice(0, 300) }) });
    if (r.getResponseCode() < 300) return true;
    P.setProperty('TG_ERR', new Date().toISOString() + ' ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); Logger.log('텔레그램 응답 ' + r.getResponseCode() + ' (TG_ERR 속성에 이유)');
    return false;
  } catch (e) { P.setProperty('TG_ERR', new Date().toISOString() + ' ' + String(e.message).split(tok).join('***')); Logger.log('텔레그램 오류 (TG_ERR 속성에 이유)'); return false; }
}
/** 텔레그램 폰 알람 시험(디스코드로는 안 보냄) */
function 텔레그램알람_시험() { Logger.log(tgAlarm_('시험 알람 — 급등락 때 이렇게 옵니다(06:00~23:59)') ? '✅ 텔레그램 시험 알람 보냄' : '❌ 실패 — 스크립트 속성 TELEGRAM_BOT_TOKEN 확인(TG_ERR 속성에 이유)'); }
/** 폰 알람 앱(ntfy) 연결: 처음 한 번 실행하면 나만의 구독 이름을 만들고(실행 로그에 나옴) 시험 알람을 보냄. 폰 ntfy 앱에서 그 이름을 구독하면 급등락 때 '차트확인' 알람이 울림 */
function ntfy준비() {
  const P = PROPS();
  if (!P.getProperty('NTFY_TOPIC')) P.setProperty('NTFY_TOPIC', 'chart-' + Utilities.getUuid().replace(/-/g, '').slice(0, 16));
  const ok = ntfySend_('시험 알람 — 급등락 때 이렇게 울립니다(06:00~23:59)');
  Logger.log((ok ? '✅ 시험 알람 보냄. ' : '⚠️ 시험 알람 실패. ') + '폰 ntfy 앱 → + 구독 → 이 이름 입력(서버는 ntfy.sh 그대로): ' + P.getProperty('NTFY_TOPIC'));
}
/** 폰 알람 앱(ntfy) 끊기 */
function ntfy끄기() { PROPS().deleteProperty('NTFY_TOPIC'); Logger.log('폰 알람 앱 연결을 끊었습니다'); }
// ntfy(무료 공개 알림 서버)로 폰 알람: 제목 '차트확인', 가장 높은 우선순위(5 = 소리·긴 진동·화면 위 팝업)
function ntfySend_(msg) {
  if (ntfyOnce_(msg)) return true;
  Utilities.sleep(1500); return ntfyOnce_(msg); // 한 번 실패하면 1.5초 뒤 다시
}
function ntfyOnce_(msg) {
  const t = PROPS().getProperty('NTFY_TOPIC'); if (!t) return false;
  try {
    const r = UrlFetchApp.fetch('https://ntfy.sh/', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({ topic: t, title: '차트확인', message: String(msg).slice(0, 300), priority: 5 }) });
    if (r.getResponseCode() < 300) return true;
    PROPS().setProperty('NTFY_ERR', new Date().toISOString() + ' ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); Logger.log('ntfy 응답 ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
    return false;
  } catch (e) { PROPS().setProperty('NTFY_ERR', new Date().toISOString() + ' ' + e.message); Logger.log('ntfy 오류 ' + e.message); return false; }
}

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
    case 'reg': return { data: reg_(String(p.codes || '').split(','), p.from) };
    case 'market': return market_();
    case 'group': return group_(p);
    case 'orderbook': return orderbook_(p);
    case 'disclosure': return { items: disclosures_(code_(p.code), int_(p.size, 20, 1, 50)) };
    case 'disclosureBody': return disclosureBody_(p);
    case 'sectorHist': return { days: sectorHist_() };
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
  let a;
  try { a = JSON.parse(getText_(url, 300)); }
  catch (e) { if (tf !== 'day') throw e; return yahooDay_(c, isIdx); } // 네이버가 막히면 일봉만 야후(비공식, 키 없음)로 대신
  return a.map((k) => { const d = k.localDate; return [Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) - 9 * 3600e3, k.openPrice, k.highPrice, k.lowPrice, k.closePrice, k.accumulatedTradingVolume]; })
    .filter((k) => k[1] > 0 && k[4] > 0);
}

/* ── 예비 출처: 야후 파이낸스 일봉(비공식, 키 없음) — 네이버가 실패할 때만. 코스피 005930.KS, 코스닥 .KQ, 지수 ^KS11·^KQ11·^KS200 ── */
function yahooDay_(c, isIdx) {
  const sym = isIdx ? { KOSPI: '^KS11', KOSDAQ: '^KQ11', KPI200: '^KS200' }[c] : null;
  const tries = sym ? [sym] : [c + '.KS', c + '.KQ'];
  for (const s of tries) {
    const r = UrlFetchApp.fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=2y&interval=1d`, { muteHttpExceptions: true }); // 브라우저 흉내 헤더를 붙이면 야후가 429로 막음
    if (r.getResponseCode() !== 200) continue;
    const j = JSON.parse(r.getContentText()), x = j.chart && j.chart.result && j.chart.result[0];
    if (!x || !x.timestamp || !x.timestamp.length) continue;
    const q = x.indicators.quote[0], out = [];
    x.timestamp.forEach((ts, i) => { const d = ymd_(new Date(ts * 1000)); const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) - 9 * 3600e3;
      if (q.open[i] > 0 && q.close[i] > 0 && (!out.length || out[out.length - 1][0] !== t)) out.push([t, q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i] || 0]); });
    if (out.length) return out;
  }
  throw new Error('네이버·야후 모두 일봉을 못 받았습니다');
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

/* ── 정규장 값: 네이버 일봉에는 저녁장(16~20시) 값이 섞여 있어, 매일 계산이 올라오기 전 며칠은 10분봉(09:00~15:30)으로 직접 만든다(reg.js) ──
 * from: yyyymmdd(최근 6거래일 안) → { 코드: { 날짜: [시, 고, 저, 종] } } */
function reg_(list, from) {
  const codes = list.map((c) => String(c).trim()).filter(Boolean).slice(0, 60).map(code_), now = Date.now(), d1 = REG.ymd(now), d0 = REG.ymd(now - 9 * 86400000);
  const start = /^\d{8}$/.test(from || '') && from > d0 ? from : d0, fin = REG.phase(now).done, key = (c) => 'r' + c + start + d1 + (fin ? 'E' : 'L'), cache = CacheService.getScriptCache(), out = {}, need = [];
  codes.forEach((c) => { const hit = cache.get(key(c)); if (hit) out[c] = JSON.parse(hit); else need.push(c); });
  for (let i = 0; i < need.length; i += 20) {
    const part = need.slice(i, i + 20);
    const rs = UrlFetchApp.fetchAll(part.map((c) => ({ url: `https://api.stock.naver.com/chart/domestic/item/${c}/minute10?startDateTime=${start}0900&endDateTime=${d1}1659`, muteHttpExceptions: true, headers: { 'User-Agent': UA } })));
    rs.forEach((r, k) => {
      if (r.getResponseCode() !== 200) return;
      try { const b = REG.bars(JSON.parse(r.getContentText('UTF-8'))); if (!fin) delete b[d1]; out[part[k]] = b; cache.put(key(part[k]), JSON.stringify(b), fin && b[d1] ? 3600 : 60); } catch (e) { /* 못 읽은 종목은 빠짐 */ }
    });
  }
  return out;
}
/* 받은 일봉 { 코드: 봉[] }을 정규장 값으로 맞춤: 앱이 올려 둔 data/reg-연월.json + 최근 며칠은 10분봉.
 * 못 맞춘 종목은 뺀다(저녁장 값으로 알리지 않게). 파일을 못 받으면 오류. 빠진 종목은 알림 계산이 10분 뒤 다시 한다 */
function regFix_(map) {
  const now = Date.now(), codes = Object.keys(map), out = {}; if (!codes.length) return out;
  const first = Math.min.apply(null, codes.map((c) => (map[c].length ? map[c][0].t : now))), ms = REG.months(first, now);
  const files = UrlFetchApp.fetchAll(ms.map((m) => ({ url: `${APP_URL}data/reg-${m}.json?t=${Math.floor(now / 600000)}`, muteHttpExceptions: true }))).map((r, i) => {
    if (r.getResponseCode() === 200) return JSON.parse(r.getContentText('UTF-8'));
    if (r.getResponseCode() === 404 && i === ms.length - 1) return null; // 달의 첫 거래일에는 이번 달 파일이 아직 없다
    throw new Error('정규장 값 파일을 못 받음 ' + ms[i]);
  });
  const tok = REG.book(files), fix = (c, ext) => { const t = tok(c); return t ? REG.fix(map[c], t, ext, now) : { cs: map[c], un: [], drop: '' }; }; // 파일에 없는 종목 = ETF 등(저녁장 없음)
  const ask = codes.filter((c) => { const f = fix(c); return f.drop || f.un.length; }), ext = ask.length ? reg_(ask, '') : {};
  codes.forEach((c) => { const f = fix(c, ext[c]), last = f.cs.length ? REG.ymd(f.cs[f.cs.length - 1].t) : ''; if (!f.drop && f.un.length < 3 && f.un.indexOf(last) < 0) out[c] = f.cs; });
  return out;
}

/* ── 시장 전체: 코스피·코스닥(지수·투자자별 순매수·프로그램·상승/하락 종목 수·거래대금) + 해외(나스닥 선물·미국 지수·환율·유가·미 국채) + 업종·테마 ── */
const GLOBAL = [
  ['nq', 'https://api.stock.naver.com/futures/NQcv1/basic', '나스닥100 선물'],
  ['ixic', 'https://api.stock.naver.com/index/.IXIC/basic', '나스닥 종합'],
  ['inx', 'https://api.stock.naver.com/index/.INX/basic', 'S&P 500'],
  ['sox', 'https://api.stock.naver.com/index/.SOX/basic', '필라델피아 반도체'],
  ['usdkrw', 'https://api.stock.naver.com/marketindex/exchange/FX_USDKRW', '원/달러'],
  ['wti', 'https://api.stock.naver.com/marketindex/energy/CLcv1', 'WTI 유가'],
  ['us10y', 'https://api.stock.naver.com/marketindex/bond/US10YT=RR', '미 국채 10년'],
];
function market_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('market2');
  if (hit) return JSON.parse(hit);
  const reqs = [
    ['KOSPI', 'https://m.stock.naver.com/api/index/KOSPI/integration'], ['KOSDAQ', 'https://m.stock.naver.com/api/index/KOSDAQ/integration'],
    ['KOSPIb', 'https://m.stock.naver.com/api/index/KOSPI/basic'], ['KOSDAQb', 'https://m.stock.naver.com/api/index/KOSDAQ/basic'],
    ['industry', 'https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=100'], ['theme', 'https://m.stock.naver.com/api/stocks/theme?page=1&pageSize=8'],
  ].concat(GLOBAL.map((g) => [g[0], g[1]]));
  const rs = UrlFetchApp.fetchAll(reqs.map((r) => ({ url: r[1], muteHttpExceptions: true, headers: { 'User-Agent': UA, Referer: 'https://m.stock.naver.com/' } })));
  const J = {}; rs.forEach((r, i) => { if (r.getResponseCode() === 200) { try { J[reqs[i][0]] = JSON.parse(r.getContentText('UTF-8')); } catch (e) { /* 빠짐 */ } } });
  const mk = (k) => {
    const a = J[k], b = J[k + 'b']; if (!a && !b) return null;
    const T = {}; ((a && a.totalInfos) || []).forEach((x) => { T[x.code] = x.value; });
    const d = (a && a.dealTrendInfo) || {}, pg = (a && a.programTrendInfo) || {}, ud = (a && a.upDownStockInfo) || {};
    return { name: (b && b.stockName) || k, close: num_(b && b.closePrice), chg: num_(b && b.compareToPreviousClosePrice), pct: num_(b && b.fluctuationsRatio), status: b && b.marketStatus,
      bizdate: d.bizdate || null, personal: num_(d.personalValue), foreign: num_(d.foreignValue), inst: num_(d.institutionalValue), // 억 원
      program: num_(pg.indexTotalReal), programNonArb: num_(pg.indexBiDifferenceReal), // 억 원
      rise: num_(ud.riseCount), fall: num_(ud.fallCount), steady: num_(ud.steadyCount), upper: num_(ud.upperCount), lower: num_(ud.lowerCount),
      valueM: num_(String(T.accumulatedTradingValue || '').replace(/[^\d,]/g, '')), hi52: num_(T.highPriceOf52Weeks), lo52: num_(T.lowPriceOf52Weeks) };
  };
  const glob = GLOBAL.map((g) => { const o0 = J[g[0]]; if (!o0) return { key: g[0], name: g[2], error: true }; const o = o0.exchangeInfo || o0;
    return { key: g[0], name: g[2], price: num_(o.closePrice), chg: num_(o.compareToPreviousClosePrice != null ? o.compareToPreviousClosePrice : o.fluctuations), pct: num_(o.fluctuationsRatio), status: o.marketStatus, at: o.localTradedAt || null, delay: o.delayTimeName || '', month: o.month || '' }; });
  const grp = (j) => ((j && j.groups) || []).map((g) => ({ no: g.no, name: g.name, pct: num_(g.changeRate), n: g.totalCount, rise: g.riseCount, fall: g.fallCount }));
  const ind = grp(J.industry);
  const out = { at: new Date().toISOString(), kospi: mk('KOSPI'), kosdaq: mk('KOSDAQ'), global: glob, sectorsUp: ind.slice(0, 6), sectorsDown: ind.slice(-6).reverse(), sectorCount: ind.length, themes: grp(J.theme) };
  try { cache.put('market2', JSON.stringify(out), 60); } catch (e) { /* 저장 안 함 */ }
  return out;
}
/* 업종(industry)·테마(theme) 하나의 종목들(등락률 순) */
function group_(p) {
  const kind = p.kind === 'theme' ? 'theme' : 'industry', no = int_(p.no, 0, 1, 99999);
  const j = getJson_(`https://m.stock.naver.com/api/stocks/${kind}/${no}?page=1&pageSize=${int_(p.size, 30, 5, 60)}`, 120);
  return { kind, no, items: (j.stocks || []).map(item_) };
}

/* ── 호가(5단계)·장전/시간외(NXT) 가격 ── */
function orderbook_(p) {
  const code = code_(p.code);
  const rs = UrlFetchApp.fetchAll([`https://m.stock.naver.com/api/stock/${code}/askingPrice`, `https://polling.finance.naver.com/api/realtime/domestic/stock/${code}`].map((u) => ({ url: u, muteHttpExceptions: true, headers: { 'User-Agent': UA, Referer: 'https://m.stock.naver.com/' } })));
  const J = rs.map((r) => { try { return r.getResponseCode() === 200 ? JSON.parse(r.getContentText('UTF-8')) : null; } catch (e) { return null; } });
  const a = J[0] || {}, q = (J[1] && J[1].datas && J[1].datas[0]) || {}, om = q.overMarketPriceInfo || null;
  const lv = (x) => ({ price: num_(x.price), qty: num_(x.count) });
  return { code, sell: (a.sellInfo || []).map(lv), buy: (a.buyInfos || []).map(lv), totalSell: num_(a.totalSell), totalBuy: num_(a.totalBuy), prevClose: a.lastClosePrice || null,
    session: q.marketSessionType || '', status: q.marketStatus || '', price: num_(q.closePrice), pct: num_(q.fluctuationsRatio), trade: q.tradeStopType && q.tradeStopType.name, tradable: q.tradableStatus,
    over: om ? { type: om.tradingSessionType, status: om.overMarketStatus, price: num_(om.overPrice), pct: num_(om.fluctuationsRatio), chg: num_(om.compareToPreviousClosePrice), at: om.localTradedAt || null } : null,
    integrated: q.integratedPriceInfo ? { vol: num_(q.integratedPriceInfo.accumulatedTradingVolumeRaw), value: num_(q.integratedPriceInfo.accumulatedTradingValueRaw) } : null };
}

/* ── 공시(거래소 시장조치 포함) ── */
function disclosures_(code, size) {
  return (getJson_(`https://m.stock.naver.com/api/stock/${code}/disclosure?pageSize=${size}&page=1`, 300) || []).map((d) => ({ id: d.disclosureId, title: d.title, datetime: d.datetime, author: d.author }));
}
function disclosureBody_(p) {
  const code = code_(p.code), id = int_(p.id, 0, 1, 9e9);
  const j = getJson_(`https://m.stock.naver.com/api/stock/${code}/disclosure/${id}`, 3600), d = (j && j.disclosure) || {};
  const text = String(d.contents || '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<(br|\/p|\/div|\/tr|\/table|\/h\d)[^>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split('\n').map((x) => x.replace(/\s+/g, ' ').replace(/(\s*\|\s*)+$/, '').trim()).filter((x) => x && x !== '|').join('\n');
  return { code, id, datetime: d.datetime || null, text: text.slice(0, 6000) };
}

/* ═════════ 🔔 디스코드 알림 (10분마다 자동 실행) ═════════
 * 처음 한 번: 편집기에서 '알림준비' 실행 → 권한 허용 → 실행 로그의 '앱 키'를 앱 🧮 도구 → 🔔 알림에 넣고 디스코드 웹훅 주소 저장.
 * 앱이 보내는 요청은 앱 키가 맞아야 받는다(doPost). 웹훅 주소·앱 키는 스크립트 속성에만 저장(코드에 없음).
 */
const PROPS = () => PropertiesService.getScriptProperties();
const kstNow_ = () => { const d = new Date(Date.now() + 9 * 3600e3); return { ymd: d.toISOString().slice(0, 10).replace(/-/g, ''), hm: d.getUTCHours() * 100 + d.getUTCMinutes(), dow: d.getUTCDay() }; };
function getJ_(k, def) { try { const v = PROPS().getProperty(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function setJ_(k, v) { PROPS().setProperty(k, JSON.stringify(v)); }

function doPost(e) {
  let out;
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}'), key = PROPS().getProperty('APP_KEY');
    if (!key) throw new Error('알림 준비 전입니다 — 편집기에서 알림준비를 먼저 실행하세요');
    if (b.key !== key) { out = { ok: false, error: 'denied' }; }
    else {
      switch (b.action) {
        case 'status': out = status_(); break;
        case 'setWebhook': {
          const u = String(b.url || '').trim();
          if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(u)) throw new Error('디스코드 웹훅 주소 모양이 아닙니다');
          PROPS().setProperty('WEBHOOK', u); out = status_(); break;
        }
        case 'setAlerts': {
          const rules = (Array.isArray(b.rules) ? b.rules : []).slice(0, 60).map(cleanRule_).filter(Boolean);
          setJ_('ALERTS', rules);
          setJ_('WATCH', (Array.isArray(b.watch) ? b.watch : []).filter((w) => w && /^[0-9A-Z]{6}$/.test(w.code)).slice(0, 40).map((w) => ({ code: w.code, name: String(w.name || '').slice(0, 30) })));
          setJ_('OPTS', { disc: !(b.opts && b.opts.disc === false), warnOnly: !!(b.opts && b.opts.warnOnly) });
          out = status_(); break;
        }
        case 'test': out = { sent: discord_('✅ **한국 주식 스캐너** 알림 연결 시험입니다.') }; break;
        default: throw new Error('알 수 없는 요청');
      }
      if (out) out.ok = true;
    }
  } catch (err) { out = { ok: false, error: String(err && err.message || err) }; }
  out.v = VERSION;
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function cleanRule_(r) {
  if (!r || !/^[0-9A-Z]{6}$/.test(r.code)) return null;
  const type = ['above', 'below', 'score', 'cond'].indexOf(r.type) >= 0 ? r.type : null; if (!type) return null;
  return { id: String(r.id || Utilities.getUuid()).slice(0, 40), code: r.code, name: String(r.name || '').slice(0, 30), type, v: Number(r.v) || 0, conds: (r.conds || []).filter((c) => KS.PRESETS[c]).slice(0, 9), once: r.once !== false, firedAt: r.firedAt || null };
}
function status_() {
  const P = PROPS(), trig = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'alertRun');
  return { webhook: !!P.getProperty('WEBHOOK'), trigger: trig, rules: getJ_('ALERTS', []), watch: getJ_('WATCH', []), opts: getJ_('OPTS', {}), lastRun: P.getProperty('LAST_RUN') || null, lastErr: P.getProperty('LAST_ERR') || null, sectorDays: sectorHist_().length };
}
function discord_(text) {
  const u = PROPS().getProperty('WEBHOOK'); if (!u) return false;
  const chunks = []; let cur = '';
  String(text).split('\n').forEach((l) => { if ((cur + '\n' + l).length > 1900) { chunks.push(cur); cur = l; } else cur = cur ? cur + '\n' + l : l; });
  if (cur) chunks.push(cur);
  let ok = true;
  chunks.forEach((c) => { for (let i = 0; i < 2; i++) { const r = UrlFetchApp.fetch(u, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ content: c }), muteHttpExceptions: true }); if (r.getResponseCode() < 300) return; if (r.getResponseCode() === 429) Utilities.sleep(1500); else { ok = false; return; } } });
  return ok;
}
const fmtW_ = (x) => (x == null ? '-' : Math.round(x).toLocaleString('ko-KR'));

/* 10분마다: ① 가격 도달 ② 새 공시(경고 공시는 강조) ③ 장 마감 뒤 하루 한 번 점수·조건 + 업종 기록 */
function alertRun() {
  const P = PROPS(), N = kstNow_();
  try {
    if (N.dow === 0 || N.dow === 6 || N.hm < 750 || N.hm > 2010) return; // 주말·밤에는 쉼
    const rules = getJ_('ALERTS', []), watch = getJ_('WATCH', []), opts = getJ_('OPTS', { disc: true });
    const msgs = []; let changed = false, late = '';
    // ① 가격 도달(정규장 9:00~15:35, 10분 간격이라 순간 터치는 놓칠 수 있음)
    const pr = rules.filter((r) => (r.type === 'above' || r.type === 'below') && !(r.once && r.firedAt));
    if (pr.length && N.hm >= 900 && N.hm <= 1535) {
      const q = {}; quote_({ codes: pr.map((r) => r.code).filter((c, i, a) => a.indexOf(c) === i).join(',') }).items.forEach((x) => { q[x.code] = x; });
      pr.forEach((r) => { const x = q[r.code]; if (!x || !x.price) return;
        if ((r.type === 'above' && x.price >= r.v) || (r.type === 'below' && x.price <= r.v)) {
          msgs.push(`${r.type === 'above' ? '🔺' : '🔻'} **${r.name || r.code}** ${fmtW_(x.price)}원 (${x.pct > 0 ? '+' : ''}${x.pct}%) — 설정 ${fmtW_(r.v)}원 ${r.type === 'above' ? '이상' : '이하'} 도달`);
          r.firedAt = new Date().toISOString(); changed = true; } });
    }
    // ② 새 공시(관심 종목 + 알림 종목)
    if (opts.disc !== false) {
      const names = {}; watch.concat(rules).forEach((w) => { if (w.name) names[w.code] = w.name; });
      const codes = watch.map((w) => w.code).concat(rules.map((r) => r.code)).filter((c, i, a) => a.indexOf(c) === i).slice(0, 40);
      const seen = getJ_('DISC_SEEN', {});
      const rs = UrlFetchApp.fetchAll(codes.map((c) => ({ url: `https://m.stock.naver.com/api/stock/${c}/disclosure?pageSize=5&page=1`, muteHttpExceptions: true, headers: { 'User-Agent': UA } })));
      rs.forEach((r, k) => {
        const c = codes[k]; if (r.getResponseCode() !== 200) return;
        let list; try { list = JSON.parse(r.getContentText('UTF-8')); } catch (e) { return; }
        if (!list.length) return;
        const last = seen[c] || 0, top = Math.max.apply(null, list.map((d) => d.disclosureId));
        if (!last) { seen[c] = top; return; } // 처음 본 종목은 기준만 잡고 보내지 않음
        list.filter((d) => d.disclosureId > last).reverse().forEach((d) => {
          const cl = EV.classify(d.title); if (opts.warnOnly && cl.kind !== 'risk' && cl.kind !== 'caution') return;
          const icon = { risk: '🚨', caution: '⚠️', dilution: '🟠', event: '📅', good: '🟢', release: '✅' }[cl.kind] || '📢';
          msgs.push(`${icon} **${names[c] || c}** 공시 [${cl.label}] ${d.title}`); });
        seen[c] = Math.max(last, top);
      });
      setJ_('DISC_SEEN', seen);
    }
    // ③ 정규장이 끝난 뒤 하루 한 번(15:45~, 수능일은 16:40~). 값을 못 받은 종목은 적어 두고(DAILY_LEFT) 10분마다 그 종목만 다시 해 본다
    const left = getJ_('DAILY_LEFT', null), again = !!left && left.d === N.ymd;
    if (N.hm >= 1545 && REG.phase(Date.now()).done && (again || P.getProperty('DAILY_DONE') !== N.ymd)) {
      if (!again) { P.setProperty('DAILY_DONE', N.ymd); try { sectorSnap_(N.ymd); } catch (e) { /* 업종 기록 실패는 넘어감 */ } }
      const today = new Date().toISOString().slice(0, 10);
      const dr = rules.filter((r) => (r.type === 'score' || r.type === 'cond') && !(r.once && r.firedAt) && (!again || left.codes.indexOf(r.code) >= 0));
      if (again && !dr.length) P.deleteProperty('DAILY_LEFT');
      if (dr.length) {
        const codes = dr.map((r) => r.code).filter((c, i, a) => a.indexOf(c) === i), bars = {}; let d = {};
        try {
          const raw = multi_({ codes: codes.join(','), days: 330 }).data;
          Object.keys(raw).forEach((c) => { if (Array.isArray(raw[c])) bars[c] = raw[c].map((k) => ({ t: k[0], o: k[1], h: k[2], l: k[3], c: k[4], v: k[5] })); });
          d = regFix_(bars);
        } catch (e) { late = String(e && e.message || e); }
        const miss = codes.filter((c) => !d[c]);
        if (miss.length) { setJ_('DAILY_LEFT', { d: N.ymd, codes: miss }); late = late || `정규장 값을 아직 못 받은 종목 ${miss.length}개`; } else P.deleteProperty('DAILY_LEFT');
        dr.forEach((r) => {
          const cs = d[r.code]; if (!cs || cs.length < 130) return;
          const I = KS.ind(cs), i = cs.length - 1;
          if (r.type === 'score') { const s = KS.techScore(cs, I, i).score; if (s >= r.v) { msgs.push(`🎯 **${r.name || r.code}** 진입 점수 ${s}점(${KS.grade(s).g}) — 설정 ${r.v}점 이상 · 종가 ${fmtW_(cs[i].c)}원`); r.firedAt = today; changed = true; } }
          else { const m = KS.matches(cs, I).filter((c) => !r.conds.length || r.conds.indexOf(c) >= 0); if (m.length) { msgs.push(`🔍 **${r.name || r.code}** 조건 일치: ${m.map((c) => KS.PRESETS[c].name).join(', ')} · 종가 ${fmtW_(cs[i].c)}원`); r.firedAt = today; changed = true; } }
        });
      }
    }
    // ④ 전 종목 계산(매일 장 마감 뒤 새 자료가 올라오면 한 번): 관심 종목의 새로 걸림·빠짐·한 조건 모자람
    if (opts.daily !== false && watch.length && N.hm >= 1600) { try { msgs.push.apply(msgs, dailyWatch_(watch)); } catch (e) { /* 자료가 없거나 늦으면 다음 10분에 다시 */ } }
    if (changed) setJ_('ALERTS', rules);
    if (msgs.length) discord_(`🇰🇷 **한국 주식 알림** ${Utilities.formatDate(new Date(), 'Asia/Seoul', 'M/d HH:mm')}\n` + msgs.join('\n'));
    P.setProperty('LAST_RUN', new Date().toISOString()); if (late) P.setProperty('LAST_ERR', new Date().toISOString() + ' ' + late); else P.deleteProperty('LAST_ERR');
  } catch (err) { P.setProperty('LAST_ERR', new Date().toISOString() + ' ' + String(err && err.message || err)); }
}

/* 전 종목 계산 자료(앱 data/daily.json — GitHub Actions가 평일 장 마감 뒤 만듦)에서 관심 종목 소식만 골라 줄로 만듦.
 * 같은 기준일 자료는 한 번만(DAILY_ASOF). 볼 것: 조건에 새로 걸림 🆕 · 빠짐 · 미너비니 7/8(한 조건만 모자람) · CANSLIM 4/7 */
const APP_URL = 'https://simplevx-ai.github.io/korea-stock/', DAILY_URL = APP_URL + 'data/daily.json';
function dailyWatch_(watch) {
  const P = PROPS(), r = UrlFetchApp.fetch(DAILY_URL + '?t=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return [];
  const d = JSON.parse(r.getContentText('UTF-8'));
  if (!d.asOf || P.getProperty('DAILY_ASOF') === d.asOf) return [];
  P.setProperty('DAILY_ASOF', d.asOf);
  const F = {}; d.fields.forEach((f, i) => { F[f] = i; });
  const by = {}; d.stocks.forEach((s) => { by[s[F.code]] = s; });
  const bit = (b, j) => b != null && !!(b & (1 << j)), nb = (b) => { let n = 0; while (b) { n += b & 1; b >>>= 1; } return n; };
  const lines = [];
  watch.forEach((w) => {
    const s = by[w.code]; if (!s) return;
    const p = s[F.p], y = s[F.y], mm = s[F.mm] || 0, cs = s[F.cs], parts = [];
    const nw = d.presets.filter((_, j) => bit(p, j) && y != null && !bit(y, j)).map((x) => x[1]);
    const out = d.presets.filter((_, j) => !bit(p, j) && bit(y, j)).map((x) => x[1]);
    if (nw.length) parts.push('🆕 ' + nw.join(', '));
    if (out.length) parts.push('빠짐: ' + out.join(', '));
    if (nb(mm) === 7) parts.push('미너비니 7/8 — 한 조건만 모자람: ' + d.mm[d.mm.findIndex((_, k) => !bit(mm, k))]);
    if (cs != null && nb(cs) === 4) parts.push('CANSLIM 4/7 (하나만 더 맞으면 5)');
    if (parts.length) lines.push(`📅 **${s[F.name]}** RS ${s[F.rs] == null ? '-' : s[F.rs]} · ${parts.join(' · ')}`);
  });
  if (lines.length) lines.unshift(`— 전 종목 계산 ${+d.asOf.slice(4, 6)}/${+d.asOf.slice(6, 8)} 장 마감 기준 —`);
  return lines;
}

/* 업종 등락 하루 기록(최근 40거래일) — 며칠째 강한/약한 업종인지 보려고 */
function sectorSnap_(ymd) {
  const j = getJson_('https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=100', 0), map = {};
  (j.groups || []).forEach((g) => { map[g.no] = [g.name, num_(g.changeRate)]; });
  const P = PROPS(); P.setProperty('SEC_' + ymd, JSON.stringify(map));
  const keys = Object.keys(P.getProperties()).filter((k) => /^SEC_\d{8}$/.test(k)).sort();
  keys.slice(0, Math.max(0, keys.length - 40)).forEach((k) => P.deleteProperty(k));
}
function sectorHist_() {
  const all = PROPS().getProperties();
  return Object.keys(all).filter((k) => /^SEC_\d{8}$/.test(k)).sort().map((k) => { try { return { d: k.slice(4), s: JSON.parse(all[k]) }; } catch (e) { return null; } }).filter(Boolean);
}


/* ═════════ 🚨 급등락 알림(비트코인·나스닥100) — 1분마다 확인 ═════════
 * OKX 1분봉으로 지금 진행 중인(+직전) 3분봉·5분봉을 만들어, 몸통(시가→현재가)이 기준 이상이면 디스코드로 @everyone 알림(폰이 울림).
 * 기준(사용자 지정): 비트코인·나스닥(US100) 모두 5분봉 ±1%(2026-12-04 3분봉 뺌). 기준의 1.6배면 '매우 큼'. 한국 시간 06:00~23:59에만 알림(새벽 조용).
 * 같은 종목·같은 방향은 10분 안에 한 번만(더 크게 커지면 한 번 더). 24시간 확인(비트코인은 늘, 나스닥 OKX 상품은 평일 거의 24시간·주말엔 멈춤).
 * 처음 한 번: 편집기에서 '급등락준비' 실행(1분 트리거 켜고 시험 알림 보냄). 끄기: '급등락끄기'.
 */
const SPIKE = [
  { key: 'BTC', name: '비트코인', inst: 'BTC-USDT-SWAP', dp: 0 },
  { key: 'NQ', name: '나스닥100', inst: 'US100-USDT-SWAP', dp: 1 },
];
// 봉 길이(분)와 기준(%) — 2026-12-04 사용자: 5분봉 장대양봉·장대음봉만(±1%), 3분봉은 뺌
const SPIKE_WIN = [[5, 1.0]];
// 알림 받는 시간(한국 시간): 06:00~23:59 — 새벽 00:00~05:59엔 보내지 않음
const SPIKE_HOURS = [6, 24];

function spikeRun() {
  const P = PROPS(), last = getJ_('SPIKE_LAST', {}), now = Date.now(), msgs = [];
  const kh = new Date(now + 9 * 3600e3).getUTCHours(); if (kh < SPIKE_HOURS[0] || kh >= SPIKE_HOURS[1]) return; // 새벽엔 조용히
  try {
    const rs = UrlFetchApp.fetchAll(SPIKE.map((s) => ({ url: `https://www.okx.com/api/v5/market/candles?instId=${s.inst}&bar=1m&limit=60`, muteHttpExceptions: true })));
    SPIKE.forEach((s, k) => {
      if (rs[k].getResponseCode() !== 200) return;
      const d = JSON.parse(rs[k].getContentText()).data || []; if (d.length < 20) return;
      const m = d.map((r) => ({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] })).sort((a, b) => a.t - b.t), price = m[m.length - 1].c;
      const avgV = m.slice(0, -10).reduce((a, x) => a + x.v, 0) / Math.max(1, m.length - 10);
      // 지금 진행 중인 5분·10분 창(시계 기준) + 바로 직전 창
      SPIKE_WIN.forEach(([w, th]) => {
        const ms = w * 60e3, cur = Math.floor(now / ms) * ms;
        [cur, cur - ms].forEach((st) => {
          const bars = m.filter((x) => x.t >= st && x.t < st + ms); if (!bars.length) return;
          const o = bars[0].o, c = bars[bars.length - 1].c, hi = Math.max.apply(null, bars.map((x) => x.h)), lo = Math.min.apply(null, bars.map((x) => x.l));
          const body = (c / o - 1) * 100; if (Math.abs(body) < th) return;
          const dir = body > 0 ? 'up' : 'dn', lvl = Math.abs(body) >= th * 1.6 ? 2 : 1, id = `${s.key}_${w}_${dir}`, prev = last[id];
          if (prev && now - prev.t < 10 * 60e3 && prev.lvl >= lvl) return; // 10분 안 같은 방향은 더 커질 때만 다시
          last[id] = { t: now, lvl };
          const vr = avgV ? bars.reduce((a, x) => a + x.v, 0) / bars.length / avgV : null;
          const f = (x) => x.toLocaleString('en-US', { maximumFractionDigits: s.dp });
          msgs.push(`${dir === 'up' ? '🔴 ▲ 급등' : '🔵 ▼ 급락'}${lvl === 2 ? ' ★매우 큼★' : ''} **${s.name}** ${w}분 **${body > 0 ? '+' : ''}${body.toFixed(2)}%** (${f(o)} → ${f(c)})${vr ? ` · 거래량 평소의 ${vr.toFixed(1)}배` : ''}\n   ${w}분 고가 ${f(hi)} · 저가 ${f(lo)} · 지금 ${f(price)}${st < cur ? ' (방금 끝난 봉)' : ' (진행 중인 봉)'}`);
        });
      });
    });
    setJ_('SPIKE_LAST', last);
    if (msgs.length) spikeSend_(`@everyone 🚨 **급등락 알림** ${Utilities.formatDate(new Date(), 'Asia/Seoul', 'M/d HH:mm')}\n` + msgs.join('\n'));
    P.setProperty('SPIKE_RUN', new Date().toISOString());
  } catch (err) { P.setProperty('SPIKE_ERR', new Date().toISOString() + ' ' + String(err && err.message || err)); }
}
// 알림 두 번에 나눠 보냄: ① 짧게 '차트확인'(@everyone으로 폰 울림 + PC는 이 말만 읽어 줌) ② 자세한 내용(소리·읽기 없음)
function spikeSend_(text) {
  // 폰 알람 앱(ntfy): 급등·급락 줄만 짧게(굵은 글씨 표시 빼고)
  const lines = String(text).replace(/@everyone\s*/g, '').replace(/\*\*/g, '').split('\n').map((x) => x.trim()).filter(Boolean);
  const hit = lines.filter((x) => /급등|급락/.test(x) && /%/.test(x));
  const short = (hit.length ? hit : lines).join('\n');
  const u = PROPS().getProperty('WEBHOOK_SPIKE') || PROPS().getProperty('WEBHOOK'); // 급등락 전용 채널 우선
  const post = (body) => { // 실패하면 1.5초 뒤 한 번 더
    for (let i = 0; i < 2; i++) {
      try { if (UrlFetchApp.fetch(u, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(body) }).getResponseCode() < 300) return true; } catch (e) {}
      if (i === 0) Utilities.sleep(1500);
    }
    return false;
  };
  if (u && post({ content: '차트확인 @everyone', tts: true, allowed_mentions: { parse: ['everyone'] } })) {
    Utilities.sleep(400);
    post({ content: String(text).replace(/@everyone\s*/g, '').slice(0, 1990), tts: false, allowed_mentions: { parse: [] } });
    return true;
  }
  // v15(사용자 지시): 디스코드로 못 보냈을 때만 폰 알람 — 텔레그램 먼저, 안 되면 ntfy
  PROPS().setProperty('SPIKE_DC_FAIL', new Date().toISOString());
  return tgAlarm_(short) || ntfySend_(short);
}

/** 편집기에서 실행해 보기: 로그에 삼성전자 일봉 수·지금 가격이 나오면 정상 */
function 연결확인() {
  Logger.log('일봉 ' + candles_('005930', 'day').length + '개');
  Logger.log(JSON.stringify(quote_({ codes: '005930' }).items[0]));
  Logger.log('거래량 상위 ' + rank_({ sort: 'quantTop', mkt: 'KOSPI', size: 5 }).items.map((x) => x.name).join(', '));
}
