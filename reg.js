/* 🕞 정규장 값 맞추기 — 일봉에 섞인 저녁장(16~20시) 값을 걷어 낸다 (앱 · 매일 계산 tools/build-daily.mjs · 중계 relay/src.gs 가 같이 씀)
 * 왜: 2026-09-14부터 거래소에 저녁장이 생겼다. 네이버 일봉의 종가는 저녁장 마지막 값이고 고가·저가에도 저녁장 값이 들어간다.
 * 어떻게: 매일 계산이 10분봉(09:00~15:30)으로 그날 정규장 값을 만들어 달마다 data/reg-연월.json 에 쌓는다. 앱은 받은 일봉에 그 값을 입힌다.
 *     가격 대신 '시가에서 몇 % 떨어졌나'만 적는다 — 시가는 저녁장과 상관없고, 나중에 액면분할로 지난 주가가 바뀌어도 그대로 맞는다.
 * ETF·ETN·지수는 저녁장이 없어 파일에 없다 → 받은 그대로 쓴다. 거래량은 하루 전체 그대로 둔다.
 * 계산만 한다(화면·네트워크 없음). 봉: {t, o, h, l, c, v}
 */
'use strict';

const REG = (() => {
  const DAY = 86400e3, H9 = 9 * 3600e3;
  const EVE = Date.UTC(2026, 8, 14) - H9; // 저녁장 첫날(한국 자정)
  const LATE = { 20261119: 60, 20271118: 60 }; // 수능일: 10:00~16:30 (해마다 확인)
  const ymd = (t) => new Date(t + H9).toISOString().slice(0, 10).replace(/-/g, '');
  const endMin = (d) => 930 + (LATE[d] || 0); // 정규장이 끝나는 분(15:30)
  const near = (a, b) => Math.abs(a - b) < 0.51;

  /* 지금이 그날 정규장의 어디쯤인가 — done: 종가가 정해짐(15:40부터) · eve: 저녁장 값이 섞이기 시작(16:00부터) */
  function phase(now) {
    const k = new Date(now + H9), d = ymd(now), m = k.getUTCHours() * 60 + k.getUTCMinutes(), e = endMin(d);
    return { d, m, done: m >= e + 10, eve: m >= e + 30 };
  }
  const done = (t, now) => { const p = phase(now), d = ymd(t); return d < p.d || (d === p.d && p.done); }; // 그 봉의 정규장이 끝났나
  const mixed = (t, now) => { const p = phase(now), d = ymd(t); return t >= EVE && (d < p.d || (d === p.d && p.eve)); }; // 저녁장 값이 섞였을 수 있는 봉인가

  /* 보정 글자: 종가[^고가][_저가] — 저마다 시가에서 떨어진 만분율(36진수). 그걸로 원까지 안 맞으면(중간가 체결 등) ~천만분율
   * '' = 고칠 것 없음 · '!' = 정규장 거래가 없던 날(봉을 뺀다) · '?' = 모름 */
  const RE = /^(~?-?[0-9a-z]+)(?:\^(~?-?[0-9a-z]+))?(?:_(~?-?[0-9a-z]+))?$/;
  const tick = (p) => (p < 2000 ? 1 : p < 5000 ? 5 : p < 20000 ? 10 : p < 50000 ? 50 : p < 200000 ? 100 : p < 500000 ? 500 : 1000);
  const grid = (b) => [b.o, b.h, b.l, b.c].every((p) => p % tick(p) === 0); // 호가 단위에 맞는 봉(수정주가가 아님)
  const at = (b, g, s) => { // 글자 → 값. s: 1(위로 +) 또는 -1(저가: 아래로 +)
    if (g[0] === '~') { const p = b.o * (1 + (s * parseInt(g.slice(1), 36)) / 1e7); return Number.isInteger(b.o) ? Math.round(p) : p; }
    const p = b.o * (1 + (s * parseInt(g, 36)) / 1e4), u = tick(p);
    return grid(b) ? Math.round(p / u) * u : Number.isInteger(b.o) ? Math.round(p) : p;
  };
  const put1 = (b, p, s) => { const r = s * (p / b.o - 1), g = Math.round(r * 1e4).toString(36); return near(at(b, g, s), p) ? g : '~' + Math.round(r * 1e7).toString(36); };

  // b: 받은 봉, r: 정규장 [시, 고, 저, 종], full: 고가·저가를 늘 적음(그날 저녁에 받은 봉은 고저가 더 벌어질 수 있음)
  function enc(b, r, full) {
    const h = full || !near(b.h, r[1]), l = full || !near(b.l, r[2]);
    if (!h && !l && near(b.c, r[3])) return '';
    return put1(b, r[3], 1) + (h ? '^' + put1(b, r[1], 1) : '') + (l ? '_' + put1(b, r[2], -1) : '');
  }
  // 봉에 보정 글자를 입힘. null = 뺄 봉, undefined = 모르거나 맞지 않음
  function dec(b, s) {
    if (s === '') return b;
    if (s === '!') return null;
    const m = RE.exec(s || '?'); if (!m) return undefined;
    const c = at(b, m[1], 1), h = m[2] ? at(b, m[2], 1) : b.h, l = m[3] ? at(b, m[3], -1) : b.l, e = 1 + b.o * 0.0002;
    // 정규장 값은 받은 봉의 고가·저가 안에 있어야 한다
    if (c > b.h + e || c < b.l - e || h > b.h + e || l < b.l - e || h < Math.max(b.o, c) - e || l > Math.min(b.o, c) + e) return undefined;
    return { t: b.t, o: b.o, h: Math.max(h, b.o, c), l: Math.min(l, b.o, c), c, v: b.v };
  }
  // 분봉으로 만든 정규장 값 [시, 고, 저, 종]을 봉에 입힘(시가가 같아야 같은 눈금)
  function put(b, r) {
    if (!r || !near(b.o, r[0])) return undefined;
    const n = (x) => (Number.isInteger(b.o) ? Math.round(x) : x);
    return { t: b.t, o: b.o, h: n(r[1]), l: n(r[2]), c: n(r[3]), v: b.v };
  }

  /* 네이버 분봉 줄 → { 날짜: 정규장 [시, 고, 저, 종] }. 15:30 봉(종가)까지만, 시간외·저녁장은 버림 */
  function bars(rows) {
    const o = {};
    for (const k of rows || []) {
      const s = String(k.localDateTime), d = s.slice(0, 8), m = +s.slice(8, 10) * 60 + +s.slice(10, 12), c = k.currentPrice;
      if (!(c > 0) || m < 540 || m > endMin(d)) continue;
      const h = k.highPrice || c, l = k.lowPrice || c, q = o[d];
      if (!q) o[d] = [k.openPrice || c, h, l, c]; else { if (h > q[1]) q[1] = h; if (l < q[2]) q[2] = l; q[3] = c; }
    }
    return o;
  }

  /* 달마다 나눈 파일 {days, s:{코드:'글자,글자,…'}} → 종목마다 '날짜 → 보정 글자' 찾기.
   * 어느 파일에도 없는 종목(ETF·지수)은 null, 아직 안 적힌 날은 undefined */
  function book(files) {
    const F = (files || []).filter((f) => f && f.days && f.s).map((f) => ({ i: new Map(f.days.map((d, k) => [d, k])), s: f.s })), memo = new Map();
    return (code) => {
      if (!memo.has(code)) {
        const a = F.filter((f) => f.s[code] !== undefined).map((f) => [f.i, String(f.s[code]).split(',')]);
        memo.set(code, a.length ? (d) => { for (const [i, t] of a) { const k = i.get(d); if (k !== undefined) return t[k] === undefined ? '' : t[k]; } return undefined; } : null);
      }
      return memo.get(code);
    };
  }
  // from(시각)부터 지금까지 봉에 필요한 파일의 연월
  function months(from, now) {
    const out = [], e = ymd(now).slice(0, 6); let d = ymd(Math.max(from, EVE)).slice(0, 6);
    while (d <= e) { out.push(d); const y = +d.slice(0, 4), m = +d.slice(4); d = m === 12 ? `${y + 1}01` : `${y}${String(m + 1).padStart(2, '0')}`; }
    return out;
  }

  /* 봉을 정규장 값으로. tok: book(코드) · ext: {날짜: [시,고,저,종]} (방금 분봉으로 만든 값)
   * un: 정규장 값을 모르는 날. 마지막 날을 모르고 그 앞날은 알면 마지막 날을 뺀다(drop) — 저녁장 값으로 계산하지 않게 */
  function fix(cs, tok, ext, now) {
    const out = [], un = [];
    for (const b of cs) {
      if (!mixed(b.t, now)) { out.push(b); continue; }
      const d = ymd(b.t), s = tok ? tok(d) : undefined;
      let r = s === undefined ? undefined : dec(b, s);
      if (r === undefined && ext) r = put(b, ext[d]);
      if (r === null) continue;
      if (r === undefined) { un.push(d); out.push(b); } else out.push(r);
    }
    let drop = '';
    const n = out.length, blind = (k) => un.includes(ymd(out[k].t));
    if (n > 1 && blind(n - 1) && !blind(n - 2)) { out.pop(); drop = un.pop(); }
    return { cs: out, un, drop };
  }

  /* 주봉: 저녁장이 생긴 주부터는 맞춘 일봉으로 다시 묶고, 그 앞 주(와 일봉이 온전히 덮지 못하는 주)는 받은 그대로 */
  function weeks(ws, ds) {
    if (!ds.length) return ws;
    const mon = (t) => t - ((new Date(t + H9).getUTCDay() + 6) % 7) * DAY, by = new Map(), a = mon(ds[0].t);
    const M0 = a < mon(EVE) ? mon(EVE) : ws.some((w) => mon(w.t) < a) ? a + 7 * DAY : a; // 일봉이 더 늦게 시작하면 그다음 주부터(새로 상장한 종목은 그 주부터)
    for (const b of ds) {
      const k = mon(b.t); if (k < M0) continue;
      const w = by.get(k);
      if (!w) by.set(k, { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }); else { w.t = b.t; w.h = Math.max(w.h, b.h); w.l = Math.min(w.l, b.l); w.c = b.c; w.v += b.v; }
    }
    return ws.filter((w) => mon(w.t) < M0).concat([...by.values()]);
  }

  return { EVE, ymd, phase, done, mixed, enc, dec, put, bars, book, months, fix, weeks };
})();
