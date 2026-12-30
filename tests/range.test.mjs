// 📏 보통 이만큼 움직인다(range.js) 단위 시험 — 실행: node tests/range.test.mjs (네트워크 없음)
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url);
const ctx = vm.createContext({ console, Math, Number, Array, Object, Set, Map, JSON, Infinity, NaN, isFinite, String, Date });
for (const f of ['signal.js', 'reg.js', 'range.js']) vm.runInContext(fs.readFileSync(new URL(f, root), 'utf8').replace(/^const (KS|REG|RG) =/m, 'globalThis.$1 ='), ctx, { filename: f });
vm.runInContext("globalThis.won = (x) => Math.round(x).toLocaleString('ko-KR'); globalThis.pct = (x, d = 2) => (x > 0 ? '+' : '') + x.toFixed(d) + '%'; globalThis.kDate = (t) => new Date(t + 9 * 3600e3).toISOString().slice(5, 10);", ctx);
const { RG } = ctx;
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) { pass++; console.log('✅', name); } else { fail++; console.log('❌', name, info !== undefined ? JSON.stringify(info) : ''); } };
const D = 86400e3, T0 = Date.UTC(2025, 0, 1) - 9 * 3600e3; // 한국 자정
let sd = 7; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647), gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const series = (n, vol, p = 50000) => Array.from({ length: n }, (_, i) => { const o = p; p *= Math.exp(gauss() * vol); return { t: T0 + i * D, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1000 }; });
const at = (i, h, m) => T0 + i * D + (h * 60 + m) * 60e3; // i번째 날 한국 h시 m분

{ const cs = series(3000, 0.02), c = cs.map((k) => k.c), r = [1, 5, 22].map((h) => RG.score(c, h, 2500).rate);
  ok('고르게 흔들리는 가짜 주가는 80% 가까이 든다', r.every((x) => x > 74 && x < 86), r); }
{ const c = series(400, 0.02).map((k) => k.c), i = 300, x = c.slice(i - 59, i + 1).map((v, k) => Math.log(v / c[i - 60 + k])), m = x.reduce((a, b) => a + b) / 60, s = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / 59);
  ok('흔들림 = 최근 60일 수익률의 표준편차', Math.abs(RG.sigma(c, i) - s) < 1e-12);
  const b = RG.band(c, i, 5); const eh = c[i] * Math.exp(1.2816 * s * Math.sqrt(5)), el = c[i] * Math.exp(-1.2816 * s * Math.sqrt(5)); ok('범위 = 종가 × e^(±1.2816σ√h), 호가 단위로 바깥쪽 맞춤', b.hi >= eh - 1e-6 && b.hi - eh < ctx.KS.tick(eh) && b.lo <= el + 1e-6 && el - b.lo < ctx.KS.tick(el) && b.hi % ctx.KS.tick(eh) === 0);
  const d = [...c]; for (let k = i + 1; k < d.length; k++) d[k] *= 3; const e = RG.band(d, i, 5); ok('뒷날 주가가 바뀌어도 그날 범위는 같다', e.lo === b.lo && e.hi === b.hi); }
{ const cs = series(400, 0.02), R = RG.calc(cs, at(500, 12, 0)), s = R.rows[0].s;
  ok('채점: 안 + 위 + 아래 = 전체, 1년 = 250번', R.rows.every((r) => r.s.hit + r.s.up + r.s.dn === r.s.n) && s.n === 250, R.rows.map((r) => r.s));
  ok('기준은 마지막 종가, 멀수록 넓다', R.base === cs[399].c && R.rows[0].hi < R.rows[1].hi && R.rows[1].hi < R.rows[2].hi);
  const c = cs.map((k) => k.c), b = RG.band(c, 398, 1), L = R.log[0]; ok('최근 채점 첫 줄 = 전날 범위와 오늘 종가', R.log.length === 10 && L.t === cs[399].t && L.c === c[399] && L.lo === b.lo && L.p === (c[399] > b.hi ? 1 : c[399] < b.lo ? -1 : 0)); }
{ const cs = series(200, 0.02), n = (h, m) => RG.closed(cs, at(199, h, m)).length;
  ok('장중 오늘 봉은 뺀다', n(8, 30) === 199 && n(15, 39) === 199);
  ok('정규장이 끝난 오늘 봉(저녁장이 열린 16~20시에도)·지난 봉은 쓴다', n(15, 40) === 200 && n(16, 0) === 200 && n(19, 30) === 200 && RG.closed(cs, at(200, 9, 30)).length === 200);
  ok('장중 표시', RG.calc(cs, at(199, 11, 0)).live === true && RG.calc(cs, at(199, 17, 0)).live === false && RG.calc(cs, at(200, 11, 0)).live === false);
  const h = cs.map((k, i) => (i === 100 ? { ...k, v: 0 } : k)), z = cs.map((k, i) => (i === 199 ? { ...k, v: 0 } : k)); // 거래 정지일이 섞이거나 오늘이 정지일
  ok('장이 끝났으면 거래 정지일이 있어도 장중이라고 하지 않는다', RG.calc(h, at(199, 16, 0)).live === false && RG.calc(z, at(199, 16, 0)).live === false && RG.calc(h, at(199, 11, 0)).live === true); }
{ const R = RG.calc(series(400, 0.02, 10500), at(500, 12, 0)); ok('채점은 화면에 보이는 범위와 같은 값으로 한다', R.log.every((x) => x.lo === ctx.KS.rnd(x.lo, 0) && x.hi === ctx.KS.rnd(x.hi, 0) && x.p === (x.c > x.hi ? 1 : x.c < x.lo ? -1 : 0))); }
{ const cs = series(200, 0.02); for (let k = 150; k < 160; k++) cs[k] = { ...cs[k], c: cs[149].c, v: 0 };
  ok('거래 정지일(거래량 0)은 뺀다', RG.closed(cs, at(300, 12, 0)).length === 190);
  ok('60일이 안 되거나 안 움직이면 계산하지 않는다', RG.calc(series(60, 0.02), at(300, 12, 0)) === null && RG.calc(series(200, 0), at(300, 12, 0)) === null && /계산할 수 없습니다/.test(RG.html(null)));
  ok('딱 61일이면 계산하고 채점은 0번', (() => { const R = RG.calc(series(61, 0.02), at(300, 12, 0)); return R && R.rows[0].s.n === 0 && /아직 채점할 날이 없습니다/.test(RG.html(R)); })()); }
{ const cs = series(200, 0.25), c = cs.map((k) => k.c), b = RG.band(c, 199, 1); ok('하루 범위는 가격제한폭 ±30%를 넘지 않는다', b.hi <= c[199] * 1.3 + 1e-9 && b.lo >= c[199] * 0.7 - 1e-9); }
{ const h = RG.html(RG.calc(series(400, 0.02), at(500, 12, 0))); ok('화면에 빈 값이 없다', !/NaN|undefined|Infinity|null/.test(h) && (h.match(/class="rgrow"/g) || []).length === 3); }
console.log(`\n${pass}개 통과, ${fail}개 실패`); if (fail) process.exit(1);
