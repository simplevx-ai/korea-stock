/* 🧪 백테스트 — 한국 주식 일봉으로 전략 A~O를 과거에 시험 (공부용, 자동 주문 없음)
 * 체결: 신호 다음 날 시가 + 슬리피지, 손절이 목표보다 먼저(같은 날 둘 다 닿으면 손절), 갭은 시가 체결, 매도 때 세금.
 */
'use strict';

const BT_DEF = { years: 2, strat: 'ALL', capital: 10000000, riskPct: 2, stopAtr: 2, rr: 2, fee: 0.015, tax: 0.2, slip: 0.1, trailAtr: 0, timeBars: 0, half: false };
const DAY = 86400e3;

// 일봉 → 주봉(월요일 시작) — 상위 봉 추세를 쓰는 전략(F·K)용
function toWeekly(cs) {
  const out = []; let cur = null;
  for (const k of cs) {
    const wk = Math.floor((k.t + 9 * 3600e3 + 3 * DAY) / (7 * DAY)), t = wk * 7 * DAY - 3 * DAY - 9 * 3600e3;
    if (!cur || cur.t !== t) { cur = { t, o: k.o, h: k.h, l: k.l, c: k.c, v: k.v }; out.push(cur); }
    else { cur.h = Math.max(cur.h, k.h); cur.l = Math.min(cur.l, k.l); cur.c = k.c; cur.v += k.v; }
  }
  return out;
}

async function viewBt(code) {
  setTitle('백테스트');
  const live = takeView();
  code = code || (await KV.get('btCode', '')) || (await KV.get('lastCode', '005930'));
  const O = Object.assign({}, BT_DEF, await KV.get('btOpt', {}));
  const keys = Object.keys(STRATS.LIST).filter((k) => k !== 'T');
  const num = (id, label, v, step, hint) => `<div><label for="${id}">${label}</label><input id="${id}" type="number" inputmode="decimal" step="${step}" value="${v}">${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  view().innerHTML = `
    <div class="card"><h2>🧪 과거로 전략 시험하기</h2>
      <div class="row"><input id="b_code" value="${esc(code)}" placeholder="종목 코드 6자리 또는 이름" style="flex:1"><button class="btn" id="b_find" type="button">찾기</button></div>
      <div id="b_res"></div><div id="b_name" class="muted" style="font-size:13px;margin-top:4px"></div>
      <label>살펴볼 기간</label><div class="chips">${[1, 2, 3].map((y) => `<button class="chip${O.years === y ? ' on' : ''}" type="button" data-y="${y}">최근 ${y}년</button>`).join('')}</div>
      <label for="b_strat">전략</label><select id="b_strat"><option value="ALL"${O.strat === 'ALL' ? ' selected' : ''}>전체 비교 (${keys.length}개 + 그냥 들고 있기)</option>${keys.map((k) => `<option value="${k}"${O.strat === k ? ' selected' : ''}>${esc(STRATS.LIST[k].name)}</option>`).join('')}</select>
      <div id="b_desc" class="muted" style="font-size:12px;margin-top:4px"></div>
      <details style="margin-top:8px"><summary><b>⚙️ 설정</b> <span class="muted" style="font-size:12px">투자금·위험·손절·비용</span></summary><div class="calcgrid">
        ${num('b_cap', '투자금(원)', O.capital, 100000)}${num('b_risk', '한 번에 잃어도 되는 돈(투자금의 %)', O.riskPct, 0.5, '손절에 걸리면 이만큼만 잃게 주식 수를 정함')}
        ${num('b_stop', '손절 거리(ATR 배)', O.stopAtr, 0.5, 'ATR=하루 평균 움직임. 2면 평균 이틀치 아래')}${num('b_rr', '목표(손절 거리의 몇 배)', O.rr, 0.5, '2면 잃을 돈의 2배에서 이익 실현')}
        ${num('b_fee', '수수료(%, 사고팔 때 각각)', O.fee, 0.001)}${num('b_tax', '매도 세금(%)', O.tax, 0.01, '2026 코스피·코스닥 0.20%, ETF 0%')}
        ${num('b_slip', '슬리피지(%)', O.slip, 0.05, '원하는 가격보다 불리하게 체결되는 정도')}${num('b_trail', '따라가는 손절(ATR 배, 0=끔)', O.trailAtr, 0.5, '오른 만큼 손절을 따라 올림')}
        ${num('b_time', '시간 손절(거래일, 0=끔)', O.timeBars, 1, '이 날 수만큼 들고 있으면 정리')}
        <div><label><input type="checkbox" id="b_half"${O.half ? ' checked' : ''}> 1R 이익에 절반 익절 + 나머지 본전 손절</label></div>
      </div></details>
      <button class="btn primary block" id="b_go" type="button" style="margin-top:10px">▶ 시험 실행</button></div>
    <div id="b_out"></div>${LEGAL}`;
  const descOf = () => { const s = $('#b_strat').value; $('#b_desc').textContent = s === 'ALL' ? '모든 전략을 같은 설정으로 시험해 비교하고 순위를 매깁니다.' : STRATS.LIST[s].desc; };
  $('#b_strat').onchange = descOf; descOf();
  view().querySelectorAll('[data-y]').forEach((b) => (b.onclick = () => { view().querySelectorAll('[data-y]').forEach((x) => x.classList.toggle('on', x === b)); O.years = +b.dataset.y; }));
  const nameIt = async () => { const c = $('#b_code').value.trim(); if (!/^\d{6}$/.test(c)) return; try { const q = await api('quote', { codes: c }, 60e3); if ($('#b_code').value.trim() === c) $('#b_name').textContent = q.items[0] ? `${q.items[0].name} · 지금 ${won(q.items[0].price)}원` : ''; } catch { /* 이름 없이 */ } };
  $('#b_find').onclick = async () => {
    const q = $('#b_code').value.trim(); if (!q || /^\d{6}$/.test(q)) { nameIt(); return; }
    const box = $('#b_res'); box.innerHTML = loading('찾는 중…');
    try { const r = await api('search', { q }, 3600e3); box.innerHTML = r.items.map((x) => `<button class="chip" type="button" data-c="${x.code}">${esc(x.name)} ${x.code}</button>`).join('') || '<div class="muted">찾은 종목이 없습니다(완전한 이름으로)</div>'; box.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { $('#b_code').value = b.dataset.c; box.innerHTML = ''; nameIt(); })); }
    catch (e) { box.innerHTML = errBox(e); }
  };
  nameIt();
  $('#b_go').onclick = () => {
    const g = (id) => Number($('#' + id).value);
    Object.assign(O, { strat: $('#b_strat').value, capital: Math.max(100000, g('b_cap') || BT_DEF.capital), riskPct: g('b_risk') || 2, stopAtr: g('b_stop') || 2, rr: g('b_rr') || 2, fee: g('b_fee') || 0, tax: g('b_tax') || 0, slip: g('b_slip') || 0, trailAtr: g('b_trail') || 0, timeBars: Math.round(g('b_time') || 0), half: $('#b_half').checked });
    const c = $('#b_code').value.trim();
    if (!/^\d{6}$/.test(c)) { toast('종목 코드 6자리를 넣거나 찾기로 고르세요'); return; }
    KV.set('btOpt', O); KV.set('btCode', c);
    runBt(c, O, live);
  };
}

let btGen = 0;
async function runBt(code, O, live) {
  const out = $('#b_out'), g = ++btGen, on = live; out.innerHTML = loading('일봉을 받아 시험하는 중…');
  live = () => on() && g === btGen; // 다시 누르면 앞 시험의 늦은 결과·실패는 버림
  const retry = window.netRetry = () => (on() ? runBt(code, O, on) : render());
  try {
    const all = await daily(code, O.years);
    // 지표 준비용으로 앞쪽 봉을 더 받았으므로, 시험은 '최근 N년' 시작 직전 60봉부터
    const startT = Date.now() - O.years * 365 * DAY;
    let s0 = all.findIndex((k) => k.t >= startT); s0 = Math.max(0, (s0 < 0 ? 0 : s0) - STRATS.warmup);
    const cs = all.slice(s0), hiCs = toWeekly(all);
    if (cs.length < STRATS.warmup + 30) throw new Error(`일봉이 ${cs.length}개라 시험할 수 없습니다(신규 상장 등)`);
    const opt = { tfMs: DAY, capital: O.capital, riskPct: O.riskPct, lev: 1, fee: O.fee, tax: O.tax, slip: O.slip, fund8h: 0, stopAtr: O.stopAtr, rr: O.rr, trailAtr: O.trailAtr, timeBars: O.timeBars, half: O.half, perYear: 250, hiCs, hiMs: 7 * DAY };
    const keys = O.strat === 'ALL' ? Object.keys(STRATS.LIST).filter((k) => k !== 'T') : [O.strat];
    const res = [];
    for (const k of keys) { try { res.push(BT.run(cs, { ...opt, strat: k })); } catch (e) { res.push({ strat: k, name: STRATS.LIST[k].name, error: e.message }); } }
    // 그냥 들고 있기(첫날 시가에 사서 마지막 날 종가에 팔기, 비용 포함)
    const b0 = cs[STRATS.warmup].o * (1 + O.slip / 100), b1 = cs[cs.length - 1].c * (1 - O.slip / 100);
    let peak = 0, mdd = 0; cs.slice(STRATS.warmup).forEach((k) => { peak = Math.max(peak, k.c); mdd = Math.min(mdd, (k.c - peak) / peak); });
    const hold = { name: '그냥 들고 있기(비교 기준)', netPct: ((b1 * (1 - O.fee / 100 - O.tax / 100)) / (b0 * (1 + O.fee / 100)) - 1) * 100, mdd: mdd * 100 };
    if (!live()) return;
    drawBt(out, code, cs, res, hold, O, REGD.note([all.reg]));
  } catch (e) { if (live()) out.innerHTML = errBox(e); }
  finally { if (window.netRetry === retry) window.netRetry = null; }
}

// 순위 점수: 수익 ÷ 최대 낙폭(위험 대비 수익) × 표본 신뢰(거래 수) + 시험 구간 성과·손익비 가산
function rankOf(r) {
  const s = r.stats, n = s.n;
  if (!n) return -999;
  const riskAdj = s.netPct / Math.max(3, Math.abs(s.mdd));
  const sample = Math.min(1, n / 20) * (n < 10 ? 0.5 : 1);
  const test = (r.segs || []).find((x) => x.name === '테스트');
  const pf = s.pf === Infinity ? 3 : s.pf || 0;
  return riskAdj * sample + (test && test.ret > 0 ? 0.3 : test && test.n ? -0.3 : 0) + Math.min(0.5, (pf - 1) * 0.25);
}

function drawBt(out, code, cs, res, hold, O, note) {
  const ok = res.filter((r) => !r.error).map((r) => ({ r, rank: rankOf(r) })).sort((a, b) => b.rank - a.rank);
  const bad = res.filter((r) => r.error);
  const from = cs[STRATS.warmup].t, to = cs[cs.length - 1].t;
  const pf = (x) => (x == null ? '-' : x === Infinity ? '∞' : x.toFixed(2));
  const medal = (i) => ['🥇', '🥈', '🥉'][i] || `${i + 1}위`;
  out.innerHTML = `
    <div class="card"><h2>📊 결과 — ${kDateY(from)} ~ ${kDateY(to)} (${cs.length - STRATS.warmup}거래일)</h2>
      <div class="muted" style="font-size:12px">투자금 ${wonT(O.capital)} · 한 번 위험 ${O.riskPct}% · 손절 ATR×${O.stopAtr} · 목표 ${O.rr}배 · 수수료 ${O.fee}% · 세금 ${O.tax}% · 슬리피지 ${O.slip}%${O.trailAtr ? ` · 따라가는 손절 ATR×${O.trailAtr}` : ''}${O.timeBars ? ` · 시간 손절 ${O.timeBars}일` : ''}${O.half ? ' · 1R 절반 익절' : ''}${note ? `<br>⚠️ ${esc(note)}` : ''}</div>
      <div class="btlist">${ok.map(({ r }, i) => { const s = r.stats; return `<div class="btrow${i === 0 && s.n >= 10 ? ' best' : ''}" data-k="${r.strat}">
        <div class="row spread"><b>${medal(i)} ${esc(r.name)}</b><b class="${updn(s.netPct)}" style="font-size:18px">${pct(s.netPct, 1)}</b></div>
        <div class="btstats"><span>거래 <b>${s.n}</b>번${s.n < 10 ? ' <em>적음</em>' : ''}</span><span>이긴 비율 <b>${s.winRate == null ? '-' : s.winRate.toFixed(0) + '%'}</b></span><span>최대 낙폭 <b class="dn">${s.mdd.toFixed(1)}%</b></span><span>이익÷손실 <b>${pf(s.pf)}</b></span><span>평균 보유 <b>${s.avgBars ? s.avgBars.toFixed(0) : '-'}일</b></span></div></div>`; }).join('')}
        <div class="btrow hold"><div class="row spread"><b>📦 ${hold.name}</b><b class="${updn(hold.netPct)}" style="font-size:18px">${pct(hold.netPct, 1)}</b></div><div class="btstats"><span>최대 낙폭 <b class="dn">${hold.mdd.toFixed(1)}%</b></span></div></div></div>
      ${bad.length ? `<div class="muted" style="font-size:12px">시험 못 한 전략: ${bad.map((r) => `${esc(r.name)}(${esc(r.error)})`).join(', ')}</div>` : ''}
      <div class="muted" style="font-size:12px;margin-top:6px">순위: 수익을 최대 낙폭으로 나눈 값(위험 대비 수익)에 거래 수(10번 미만 감점)·마지막 ‘테스트’ 구간 성과·이익÷손실을 더해 정함. 줄을 누르면 거래 내역.</div></div>
    <div class="card expert"><h2>🧑‍💼 전문가 코멘트 (규칙으로 작성)</h2><ul>${comment(ok, hold, O, cs).map((x) => `<li>${x}</li>`).join('')}</ul></div>
    <div class="card" id="b_detail"></div>`;
  const detail = (k) => {
    const r = res.find((x) => x.strat === k); if (!r || r.error) return;
    out.querySelectorAll('.btrow').forEach((x) => x.classList.toggle('sel', x.dataset.k === k));
    const s = r.stats;
    $('#b_detail').innerHTML = `<h2>📜 ${esc(r.name)}</h2><div class="muted" style="font-size:12px">${esc(r.desc)}</div>
      <canvas id="b_cv" class="chart small" aria-label="자산 곡선"></canvas>
      <div class="grid3" style="margin-top:6px">${[['최종 자산', wonT(s.final)], ['평균 이익', wonT(s.avgWin)], ['평균 손실', wonT(s.avgLoss)], ['최대 연속 손실', s.maxLossStreak + '번'], ['평균 R', s.avgR == null ? '-' : s.avgR.toFixed(2)], ['샤프', s.sharpe == null ? '-' : s.sharpe.toFixed(2)]].map(([a, b]) => `<div class="stat"><div class="muted" style="font-size:11px">${a}</div><b style="font-size:15px">${b}</b></div>`).join('')}</div>
      ${r.segs && r.segs.length ? `<h4>기간을 셋으로 나눠 보면 (앞 60% · 20% · 마지막 20%)</h4><div class="tblwrap"><table class="itbl num"><tr><th>구간</th><th>수익</th><th>낙폭</th><th>거래</th><th>이긴 비율</th></tr>${r.segs.map((g) => `<tr><td>${esc(g.name)}</td><td class="${updn(g.ret)}">${pct(g.ret, 1)}</td><td>${g.mdd.toFixed(1)}%</td><td>${g.n}</td><td>${g.win == null ? '-' : g.win.toFixed(0) + '%'}</td></tr>`).join('')}</table></div>` : ''}
      <h4>거래 내역 (최근 순)</h4><div class="tblwrap"><table class="itbl num"><tr><th>산 날</th><th>판 날</th><th>산 값</th><th>판 값</th><th>손익</th><th>이유</th></tr>${r.trades.slice().reverse().slice(0, 60).map((t) => `<tr><td>${kDateY(t.entryT)}</td><td>${kDateY(t.exitT)}</td><td>${won(t.entry)}</td><td>${won(t.exit)}</td><td class="${updn(t.pnl)}">${t.pnl >= 0 ? '+' : ''}${wonT(t.pnl)}</td><td class="muted">${esc(t.why)}${t.part ? '(일부)' : ''}</td></tr>`).join('') || '<tr><td colspan="6">거래 없음</td></tr>'}</table></div>
      ${r.open ? `<div class="zonebox zb">지금 들고 있는 상태: ${kDateY(r.open.entryT)}에 ${won(r.open.entry)}원 · 손절 ${won(r.open.stop)} · 목표 ${won(r.open.target)} · 평가 ${r.open.unreal >= 0 ? '+' : ''}${wonT(r.open.unreal)}</div>` : ''}`;
    drawCurve($('#b_cv'), r.curve, O.capital);
  };
  out.querySelectorAll('.btrow[data-k]').forEach((x) => (x.onclick = () => detail(x.dataset.k)));
  if (ok.length) detail(ok[0].r.strat);
}

function comment(ok, hold, O, cs) {
  const L = [];
  if (!ok.length) return ['시험할 수 있는 전략이 없었습니다.'];
  const top = ok[0].r, s = top.stats;
  const beat = ok.filter(({ r }) => r.stats.netPct > hold.netPct && r.stats.n >= 5);
  L.push(`<b>1위는 ${esc(top.name)}</b> — 수익 ${pct(s.netPct, 1)}, 최대 낙폭 ${s.mdd.toFixed(1)}%, 거래 ${s.n}번.`);
  L.push(hold.netPct > s.netPct ? `같은 기간 <b>그냥 들고 있기(${pct(hold.netPct, 1)})가 1위보다 나았습니다</b>. 다만 들고 있기는 낙폭이 ${hold.mdd.toFixed(1)}%였습니다 — 낙폭을 견딜 수 있는지가 관건.` : `1위가 그냥 들고 있기(${pct(hold.netPct, 1)})보다 나았습니다. 들고 있기 낙폭 ${hold.mdd.toFixed(1)}% vs 1위 ${s.mdd.toFixed(1)}%.`);
  if (s.n < 10) L.push(`⚠️ 1위의 거래가 <b>${s.n}번뿐</b>입니다. 이 정도면 운으로도 나오는 결과라 믿기 어렵습니다. 기간을 늘리거나 다른 종목에서도 시험해 보세요.`);
  const test = (top.segs || []).find((x) => x.name === '테스트');
  if (test) L.push(test.ret > 0 ? `마지막 20% 기간(‘테스트’)에서도 ${pct(test.ret, 1)}로 이익 — 최근에도 통했다는 신호.` : `마지막 20% 기간(‘테스트’)에서는 ${pct(test.ret, 1)} — <b>최근엔 잘 안 맞았습니다</b>. 시장 성격이 바뀌었을 수 있음.`);
  L.push(`⚠️ 전략 ${ok.length}개를 한꺼번에 비교하면 1위는 <b>운이 좋았던 전략일 가능성</b>이 큽니다(과최적화). 1위 설정을 다른 종목·다른 기간에 그대로 넣어도 비슷한지 확인하는 게 먼저입니다.`);
  if (beat.length === 0) L.push('거래 5번 이상인 전략 중 들고 있기를 이긴 것이 없습니다 — 이 종목은 이 기간에 <b>추세가 강해 사고팔수록 손해</b>였던 경우입니다.');
  const trendUp = cs[cs.length - 1].c > cs[STRATS.warmup].o * 1.2, trendDn = cs[cs.length - 1].c < cs[STRATS.warmup].o * 0.85;
  L.push(trendUp ? '이 기간은 크게 오른 장이라 추세 추종(돌파·정배열·골든크로스)이 유리하고 과매도 반등형은 불리했을 수 있습니다.' : trendDn ? '이 기간은 내린 장이라 대부분의 매수 전략이 불리합니다. 이길 때보다 덜 잃는 전략을 높이 보세요.' : '이 기간은 오르내린 장이라 반등형(RSI·볼린저·이격도)이 상대적으로 유리할 수 있습니다.');
  if ((O.fee + O.tax / 2) < 0.05) L.push('비용을 아주 낮게 잡았습니다. 실제 수수료·세금으로 다시 확인하세요.');
  L.push('결과는 과거 계산일 뿐 앞으로의 수익을 보장하지 않습니다. 실제 돈을 넣기 전에 작은 금액·모의로 먼저 확인하세요.');
  return L;
}

function drawCurve(cv, curve, cap) {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 320, H = cv.clientHeight || 140; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  if (!curve.length) return;
  const v = curve.map((p) => p.eq), lo = Math.min(cap, ...v), hi = Math.max(cap, ...v), y = (e) => 6 + (1 - (e - lo) / (hi - lo || 1)) * (H - 18), x = (i) => (i / Math.max(1, v.length - 1)) * (W - 4) + 2;
  g.strokeStyle = 'rgba(128,128,128,.5)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, y(cap)); g.lineTo(W, y(cap)); g.stroke(); g.setLineDash([]);
  g.strokeStyle = v[v.length - 1] >= cap ? '#D64545' : '#2F6FE0'; g.lineWidth = 1.6; g.beginPath(); v.forEach((e, i) => (i ? g.lineTo(x(i), y(e)) : g.moveTo(x(i), y(e)))); g.stroke();
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--muted') || '#888'; g.font = '10px sans-serif'; g.fillText(`시작 ${wonT(cap)} → ${wonT(v[v.length - 1])}`, 4, H - 3);
}
