// 주도주·시장 날씨 계산(lead.js) 단위 시험 — 실행: node tests/lead.test.mjs (네트워크 없음)
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url);
const ctx = vm.createContext({ console, Math, Number, Array, Object, Set, Map, JSON, Infinity, NaN, isFinite, String });
vm.runInContext(fs.readFileSync(new URL('lead.js', root), 'utf8').replace(/^const LEAD =/m, 'globalThis.LEAD ='), ctx, { filename: 'lead.js' });
const { LEAD } = ctx;
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) { pass++; console.log('✅', name); } else { fail++; console.log('❌', name, info !== undefined ? JSON.stringify(info) : ''); } };
const D = 86400e3, T0 = Date.UTC(2025, 0, 1);
// 결정적 가짜 일봉: drift = 하루 평균 변화
function series(n, drift, seed = 7, vol = 0.012) {
  let s = seed, p = 100; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, (_, i) => { const o = p; p = p * (1 + drift + (rnd() - 0.5) * vol); return { t: T0 + i * D, o, h: Math.max(o, p) * 1.003, l: Math.min(o, p) * 0.997, c: p, v: 1000 + rnd() * 500 }; });
}

// 1) 최근 n봉 최고·최저 = 단순 계산과 같음
{ const a = series(400, 0.0005).map((k) => k.h), mx = LEAD.rollMax(a, 250), mn = LEAD.rollMin(a, 250);
  let same = true; for (let i = 59; i < a.length; i++) { const w = a.slice(Math.max(0, i - 249), i + 1); if (Math.abs(mx[i] - Math.max(...w)) > 1e-12 || Math.abs(mn[i] - Math.min(...w)) > 1e-12) same = false; }
  ok('52주 최고·최저(덱 계산) = 단순 계산', same && mx[58] === null); }
// 2) RS 원점수: 63봉 전엔 null, 지수보다 많이 오른 종목이 더 큼, 미래 봉이 바뀌어도 그날 값은 같음
{ const up = series(300, 0.002), flat = series(300, 0.0), idx = series(300, 0.0005, 11).map((k) => k.c);
  const cu = up.map((k) => k.c), cf = flat.map((k) => k.c);
  ok('RS 원점수 — 63봉 전엔 계산 안 함', LEAD.rsRaw(cu, idx, 50) === null && LEAD.rsRaw(cu, idx, 63) !== null);
  ok('RS 원점수 — 더 오른 종목이 더 큼', LEAD.rsRaw(cu, idx, 299) > LEAD.rsRaw(cf, idx, 299));
  const cut = cu.slice(0, 200), icut = idx.slice(0, 200);
  ok('RS 원점수 — 미래 봉을 보지 않음', LEAD.rsRaw(cut, icut, 199) === LEAD.rsRaw(cu, idx, 199)); }
// 3) 백분위 1~99
{ const r = LEAD.ratings([5, null, -3, 10, 0]); ok('RS 등급 — 가장 낮으면 1, 가장 높으면 99, 빈 값은 그대로', r[2] === 1 && r[3] === 99 && r[1] === null && r[0] > r[4], r); }
// 4) 미너비니: 꾸준히 오르는 종목은 1~7번 통과, RS 없으면 8번만 실패 / 내리는 종목은 대부분 실패
{ const cs = series(400, 0.002), c = cs.map((k) => k.c), M = { 50: LEAD.sma(c, 50), 150: LEAD.sma(c, 150), 200: LEAD.sma(c, 200) };
  const hi = LEAD.rollMax(cs.map((k) => k.h), 250), lo = LEAD.rollMin(cs.map((k) => k.l), 250), i = 399;
  const m1 = LEAD.mmChecks(c, M, i, hi[i], lo[i], null), m2 = LEAD.mmChecks(c, M, i, hi[i], lo[i], 85);
  ok('미너비니 — 오르는 종목 7/8, RS 85면 8/8', m1.slice(0, 7).every(Boolean) && !m1[7] && m2.every(Boolean), m1);
  const ds = series(400, -0.002), dc = ds.map((k) => k.c), DM = { 50: LEAD.sma(dc, 50), 150: LEAD.sma(dc, 150), 200: LEAD.sma(dc, 200) };
  const dm = LEAD.mmChecks(dc, DM, i, LEAD.rollMax(ds.map((k) => k.h), 250)[i], LEAD.rollMin(ds.map((k) => k.l), 250)[i], 10);
  ok('미너비니 — 내리는 종목은 거의 실패', dm.filter(Boolean).length <= 1, dm); }
// 5) EPS 성장률(네이버 재무 모양)
{ const fin = { financeInfo: { trTitleList: [{ key: '202509', isConsensus: 'N' }, { key: '202606', isConsensus: 'N' }, { key: '202609', isConsensus: 'N' }, { key: '202612', isConsensus: 'Y' }],
    rowList: [{ title: 'EPS', columns: { 202509: { value: '1,000' }, 202606: { value: '1,200' }, 202609: { value: '1,500' }, 202612: { value: '9,999' } } }] } };
  const q = LEAD.epsGrowth(fin, true), y = LEAD.epsGrowth(fin, false);
  ok('EPS — 분기는 1년 전 같은 분기와 비교(전망치 제외)', q.last === '202609' && q.prev === '202509' && Math.abs(q.growth - 50) < 1e-9, q);
  ok('EPS — 연간은 바로 전과 비교', y.prev === '202606' && Math.abs(y.growth - 25) < 1e-9, y);
  const turn = LEAD.epsGrowth({ financeInfo: { trTitleList: [{ key: '202509' }, { key: '202609' }], rowList: [{ title: 'EPS', columns: { 202509: { value: '-10' }, 202609: { value: '20' } } }] } }, true);
  ok('EPS — 적자→흑자는 성장률 없이 흑자 전환 표시', turn.growth === null && turn.turn === true); }
// 6) CANSLIM: 통과·자료 있음 비트
{ const r = LEAD.canslim({ gq: 30, ga: null, c: 95, hi: 100, bigVol: true, rs: 85, flow20: -5, weather: 70 });
  ok('CANSLIM — C·N·S·L·M 통과, A는 자료 없음, I 실패', r.n === 5 && !LEAD.has(r.known, 1) && LEAD.has(r.known, 5) && !LEAD.has(r.pass, 5), r); }
// 7) 시장 날씨: 꾸준한 상승장은 높고, 하락장은 낮음
{ const upW = LEAD.weather(series(300, 0.0015), { above50: 70, hi: 30, lo: 3 }), dnW = LEAD.weather(series(300, -0.0015), { above50: 20, hi: 2, lo: 40 });
  ok('시장 날씨 — 상승장 60점 이상', upW.score >= 60, upW.score);
  ok('시장 날씨 — 하락장 40점 미만', dnW.score < 40, dnW.score);
  ok('시장 날씨 — 항목 점수 합 = 총점, 만점 100', upW.items.reduce((s, x) => s + x.pts, 0) === upW.score && upW.items.reduce((s, x) => s + x.max, 0) === 100); }
// 8) 분산일: 내리면서 거래량이 늘어난 날만 셈
{ const cs = series(120, 0.001, 5, 0.0); for (let k = 110; k < 120; k++) { cs[k].c = cs[k - 1].c * (k % 2 ? 0.99 : 1.005); cs[k].v = k % 2 ? 5000 : 1000; }
  const w = LEAD.weather(cs, null); ok('분산일 — 내리고 거래량 늘어난 5일', w.dd === 5, w.dd); }

console.log(`\n통과 ${pass} · 실패 ${fail}`);
if (fail) process.exit(1);
