// 🕞 정규장 값 맞추기(reg.js) 단위 시험 — 실행: node tests/reg.test.mjs (네트워크 없음)
import fs from 'node:fs';
import vm from 'node:vm';
const ctx = vm.createContext({ Math, Number, Array, Object, Set, Map, JSON, String, Date, isFinite, parseInt });
vm.runInContext(fs.readFileSync(new URL('../reg.js', import.meta.url), 'utf8').replace(/^const REG =/m, 'globalThis.REG ='), ctx);
const { REG } = ctx;
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) { pass++; console.log('✅', name); } else { fail++; console.log('❌', name, info !== undefined ? JSON.stringify(info) : ''); } };
const T = (d, h = 0, m = 0) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), h - 9, m); // 한국 시각
const bar = (d, o, h, l, c, v = 1000) => ({ t: T(d), o, h, l, c, v });
const val = (b) => b && [b.o, b.h, b.l, b.c].join('/');

{ const p = (d, h, m) => REG.phase(T(d, h, m)), t = T('20261230');
  ok('정규장은 15:40부터 끝난 것으로, 저녁장 값은 16:00부터 섞인 것으로 본다', !p('20261230', 15, 39).done && p('20261230', 15, 40).done && !p('20261230', 15, 59).eve && p('20261230', 16, 0).eve);
  ok('수능일은 한 시간 늦게 끝난다', !p('20261119', 15, 50).done && !p('20261119', 16, 39).done && p('20261119', 16, 40).done && !p('20261119', 16, 59).eve);
  ok('그 봉의 날이 지났으면 끝난 봉', REG.done(t, T('20261230', 15, 40)) && REG.done(t, T('20261231', 0, 1)) && !REG.done(t, T('20261230', 15, 39)) && !REG.done(T('20261231'), T('20261230', 23, 0)));
  ok('저녁장 첫날(2026-09-14) 앞의 봉은 섞이지 않았다', !REG.mixed(T('20260911'), T('20261230', 20, 0)) && REG.mixed(T('20260914'), T('20261230', 20, 0)) && !REG.mixed(t, T('20261230', 15, 59)) && REG.mixed(t, T('20261230', 16, 0))); }

{ // 가짜 봉 2만 개: 정규장 값에 저녁장 값을 덧붙인 봉에서 정규장 값을 원 단위까지 되살리는가
  let sd = 11; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647), pick = (a) => a[Math.floor(rnd() * a.length)];
  const tick = (p) => (p < 2000 ? 1 : p < 5000 ? 5 : p < 20000 ? 10 : p < 50000 ? 50 : p < 200000 ? 100 : p < 500000 ? 500 : 1000), G = (p) => Math.max(1, Math.round(p / tick(p)) * tick(p));
  let bad = 0, none = 0, short = 0, n = 0; const ex = [];
  for (let i = 0; i < 20000; i++) {
    const p = 300 * Math.pow(4000, rnd()), o = G(p), c = G(o * (0.75 + rnd() * 0.5)), half = rnd() < 0.05 ? tick(c) / 2 : 0, cc = half ? Math.floor(c + half) : c; // 중간가 체결 종가
    const h = Math.max(o, cc, G(o * (1 + rnd() * 0.2))), l = Math.min(o, cc, G(o * (1 - rnd() * 0.2))), e = G(o * (0.72 + rnd() * 0.56)); // e: 저녁장 마지막 값
    const b = bar('20261001', o, Math.max(h, e), Math.min(l, e), e), full = rnd() < 0.3, s = REG.enc(b, [o, h, l, cc], full), r = REG.dec(b, s); n++;
    if (!r) none++; else if (r.h !== h || r.l !== l || r.c !== cc) { bad++; if (ex.length < 3) ex.push([val(b), [o, h, l, cc].join('/'), s, val(r)]); }
    if (s === '' && (b.h !== h || b.l !== l || b.c !== cc)) short++;
    if (full && !/\^.*_/.test(s)) short++;
  }
  ok(`저녁장 값이 섞인 봉 ${n.toLocaleString('ko-KR')}개에서 정규장 고가·저가·종가를 원 단위까지 되살린다`, !bad && !none && !short, { bad, none, short, ex }); }

{ const b = bar('20261230', 180000, 185000, 175000, 176500), s = REG.enc(b, [180000, 184000, 175500, 176100]);
  ok('고칠 것이 없으면 빈 글자, 있으면 바뀐 것만 적는다', REG.enc(b, [180000, 185000, 175000, 176500]) === '' && !/[\^_]/.test(REG.enc(b, [180000, 185000, 175000, 176100])) && /\^/.test(s) && /_/.test(s), s);
  const f = { t: b.t, o: 36000, h: 37000, l: 35000, c: 35300, v: 5000 }, r = REG.dec(f, s); // 나중에 5대 1로 나뉘어 지난 봉이 5분의 1로 바뀐 뒤
  ok('적어 둔 뒤 액면분할이 돼도 그대로 맞는다', r && Math.abs(r.c - 35220) <= 50 && Math.abs(r.h - 36800) <= 50 && Math.abs(r.l - 35100) <= 50, val(r));
  const z = { t: b.t, o: 1234.5678, h: 1300.25, l: 1200.125, c: 1250.75, v: 1 }, q = REG.dec(z, REG.enc(z, [1234.5678, 1290.5, 1210.25, 1240.4])); // 수정주가라 소수점이 있는 봉
  ok('소수점이 있는 봉도 맞춘다', q && Math.abs(q.c - 1240.4) < 0.52 && Math.abs(q.h - 1290.5) < 0.52 && Math.abs(q.l - 1210.25) < 0.52, val(q));
  ok("'!'는 뺄 봉, '?'와 모르는 글자는 모름", REG.dec(b, '!') === null && [undefined, '?', '1^', 'A', '가', '1_2_3', '--1'].every((x) => REG.dec(b, x) === undefined));
  ok('받은 봉의 고가·저가를 벗어나는 값은 받지 않는다(다른 날·다른 종목 값)', REG.dec(b, (1000).toString(36)) === undefined && REG.dec(b, (-1000).toString(36)) === undefined); }

{ const row = (s, o, h, l, c) => ({ localDateTime: s + '00', openPrice: o, highPrice: h, lowPrice: l, currentPrice: c });
  const a = REG.bars([row('202612300850', 90, 90, 90, 90), row('202612300900', 100, 110, 95, 105), row('202612301520', 105, 106, 101, 102), row('202612301530', 103, 103, 103, 103), row('202612301540', 103, 103, 103, 103), row('202612301600', 104, 130, 80, 120)]);
  ok('10분봉에서 09:00~15:30만 묶는다(장 전·시간외·저녁장은 버림)', a[20261230].join('/') === '100/110/95/103', a);
  const u = REG.bars([row('202611191000', 100, 110, 95, 105), row('202611191630', 107, 107, 107, 107), row('202611191700', 140, 140, 140, 140)]); ok('수능일은 16:30 종가까지', u[20261119].join('/') === '100/110/95/107', u);
  ok('빈 자료', Object.keys(REG.bars([])).length === 0 && Object.keys(REG.bars(null)).length === 0); }

{ const files = [{ days: ['20260929', '20260930'], s: { '000001': 'a,b', '000002': ',b' } }, null, { err: '응답 500' }, { days: ['20261001', '20261002', '20261005'], s: { '000001': 'c', '000003': '?,!' } }], bk = REG.book(files), a = bk('000001'), c = bk('000003');
  ok('달마다 나눈 파일을 이어 읽는다', a('20260929') === 'a' && a('20260930') === 'b' && a('20261001') === 'c' && bk('000002')('20260929') === '' && bk('000002')('20260930') === 'b');
  ok('줄 끝에서 줄여 적은 날은 고칠 것 없음, 파일에 없는 날은 모름', a('20261002') === '' && a('20261005') === '' && a('20261006') === undefined && c('20261001') === '?' && c('20261002') === '!');
  ok('어느 파일에도 없는 종목(ETF·지수)은 null', bk('069500') === null && bk('KOSPI') === null);
  ok('받아야 할 달: 저녁장이 생긴 달부터, 해가 바뀌어도 이어짐', REG.months(T('20240102'), T('20270104', 9)).join() === '202609,202610,202611,202612,202701' && REG.months(T('20261215'), T('20261230')).join() === '202612'); }

{ const cs = [bar('20260911', 100, 120, 90, 110), bar('20261228', 1000, 1100, 900, 1080), bar('20261229', 1000, 1100, 900, 1080), bar('20261230', 1000, 1100, 900, 1080)], t = { 20261228: REG.enc(cs[1], [1000, 1050, 950, 1020]), 20261229: REG.enc(cs[2], [1000, 1050, 950, 990]) }, tok = (d) => t[d];
  const a = REG.fix(cs, tok, null, T('20261230', 21)), b = REG.fix(cs, tok, { 20261230: [1000, 1040, 960, 1010] }, T('20261230', 21));
  ok('지난 날은 맞추고, 아직 모르는 오늘 봉은 뺀다(저녁장 값으로 계산하지 않음)', a.cs.length === 3 && a.drop === '20261230' && !a.un.length && val(a.cs[0]) === '100/120/90/110' && a.cs[1].c === 1020 && a.cs[2].c === 990, a);
  ok('분봉으로 만든 오늘 값이 있으면 그 값으로', b.cs.length === 4 && !b.drop && val(b.cs[3]) === '1000/1040/960/1010', b);
  ok('16시 전 오늘 봉은 받은 그대로', val(REG.fix(cs, tok, null, T('20261230', 15, 45)).cs[3]) === val(cs[3]));
  const c = REG.fix(cs, (d) => (d === '20261228' ? '?' : d === '20261230' ? '' : t[d]), null, T('20261230', 21)); ok('중간에 모르는 날은 받은 값을 두고 알린다', c.cs.length === 4 && c.un.join() === '20261228' && !c.drop && c.cs[1].c === 1080, c);
  const d = REG.fix(cs, (x) => (x === '20261229' ? '!' : ''), null, T('20261230', 21)); ok('정규장 거래가 없던 날은 뺀다', d.cs.length === 3 && d.cs.every((x) => REG.ymd(x.t) !== '20261229'));
  ok('시가가 다른 값(다른 눈금)은 입히지 않는다', REG.fix(cs, tok, { 20261230: [500, 520, 480, 505] }, T('20261230', 21)).drop === '20261230'); }

{ const D = ['20260907', '20260911', '20260914', '20260915', '20260918', '20260921'].map((d, i) => bar(d, 100 + i, 110 + i, 90 + i, 105 + i, 10)), W = [bar('20260904', 80, 99, 70, 95, 7), bar('20260911', 100, 111, 90, 106, 20), bar('20260918', 102, 199, 9, 150, 30), bar('20260921', 105, 199, 9, 150, 10)], w = REG.weeks(W, D);
  ok('주봉: 저녁장이 생긴 주부터 맞춘 일봉으로 다시 묶고 앞 주는 그대로', w.length === 4 && w[0] === W[0] && w[1] === W[1] && val(w[2]) === '102/114/92/109' && w[2].v === 30 && val(w[3]) === '105/115/95/110', w.map(val));
  const L = D.slice(4), z = REG.weeks(W, L); // 일봉이 9/18(금)부터: 그 주는 다 덮지 못하므로 받은 주봉을 그대로, 다음 주부터 맞춘 값
  ok('주봉: 일봉이 늦게 시작하면 사이가 비지 않고 온전한 주부터 바꿈', z.length === 4 && z[2] === W[2] && val(z[3]) === '105/115/95/110', z.map(val));
  const n = REG.weeks(W.slice(2), L); // 9/18에 새로 상장한 종목: 첫 주도 맞춘 일봉으로
  ok('주봉: 새로 상장한 종목은 첫 주부터 맞춘 값', n.length === 2 && val(n[0]) === '104/114/94/109', n.map(val));
  ok('주봉: 일봉이 없으면 받은 그대로', REG.weeks(W, []) === W); }

{ const now = Date.parse('2026-12-30T21:00:00+09:00'), cs = ['20261210', '20261228', '20261229', '20261230'].map((d) => bar(d, 1000, 1050, 950, 1020, 10)), k = (m) => (d) => m[d];
  const a = REG.fix(cs, k({ 20261210: '?', 20261228: '', 20261229: '' }), null, now); ok('예전에 모르는 날이 있어도, 모르는 마지막 날은 뺀다', a.drop === '20261230' && a.cs.length === 3 && a.un.join() === '20261210', a);
  const b = REG.fix(cs, k({ 20261210: '', 20261228: '' }), null, now); ok('마지막 이틀을 모르면 빼지 않고 모르는 날로 알린다', b.drop === '' && b.cs.length === 4 && b.un.join() === '20261229,20261230', b); }

console.log(`\n${pass}개 통과, ${fail}개 실패`); if (fail) process.exit(1);
