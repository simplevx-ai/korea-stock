/* 📈 종목 분석 — 차트·진입 점수·분할 매수/매도 계획·지표·수급·기업 정보·뉴스 (공부용, 자동 주문 없음) */
'use strict';

const CTF = [['day', '일봉'], ['week', '주봉'], ['m5', '5분'], ['m15', '15분'], ['m30', '30분'], ['m60', '60분']];

async function viewStock(code, tf) {
  tf = CTF.some((x) => x[0] === tf) ? tf : 'day';
  const live = takeView();
  setTitle('종목 분석', true);
  view().innerHTML = loading('시세·지표·수급을 받는 중… (처음엔 10~20초)');
  const W = await getWatch();
  const [q, cs, info, trend, news] = await Promise.all([
    api('quote', { codes: code }, 20e3).catch(() => null),
    daily(code, 3),
    api('info', { code }, 5 * 60e3).then((d) => d.info).catch(() => null),
    api('trend', { code, size: 20 }, 5 * 60e3).then((d) => d.trend).catch(() => null),
    api('news', { code, size: 12 }, 5 * 60e3).then((d) => d.news).catch(() => null),
  ]);
  if (!live()) return;
  const Q = (q && q.items && q.items[0]) || {}, name = Q.name || (info && info.stockName) || code;
  setTitle(name, true);
  if (cs.length < 130) { view().innerHTML = `<div class="card errbox">일봉이 ${cs.length}개뿐이라(신규 상장 등) 점수를 계산할 수 없습니다.</div>`; return; }
  // 장중이면 마지막 일봉을 지금 가격으로 맞춤(네이버 일봉은 장중에도 오늘 봉이 들어옴)
  const I = KS.ind(cs), i = cs.length - 1, last = cs[i];
  const T = KS.techScore(cs, I, i), F = KS.flowScore(flatTrend(trend)), adj = Math.max(0, Math.min(100, T.score + (F ? F.pts : 0)));
  const G = KS.grade(adj), H = KS.history(cs, I, T.score, 10), H5 = KS.history(cs, I, T.score, 5);
  const budget = await KV.get('budget', 10000000);
  const P = KS.plan(cs, I, { budget });
  const SS = KS.sellScore(cs, I), conds = KS.matches(cs, I), inWatch = W.some((x) => x.code === code);
  const price = Q.price || last.c, open = inSession(Q.status), note = REGD.note([cs.reg]);
  // 지금 가격이 정규장 종가와 다르면(저녁장·장 시작 전) 점수가 어느 값으로 계산됐는지 알려 줌
  const basis = open ? '장중 — 오늘 봉은 아직 진행 중이라 점수가 바뀔 수 있음' : `점수 기준: ${kDate(last.t)} 정규장 종가 ${won(last.c)}원${Q.price && Q.price !== last.c ? ' · 위 가격은 정규장 밖(저녁장 등) 가격' : ''}`;

  const closes = new Map(cs.slice(-40).map((k) => [REG.ymd(k.t), k.c])); // 수급 표의 종가도 정규장 값으로(네이버 표에는 저녁장 값이 들어 있음)

  view().innerHTML = `
    <div class="card"><div class="row spread"><div><b style="font-size:18px">${esc(name)}</b> <span class="muted">${code}</span>${info && info.stockEndType && info.stockEndType !== 'stock' ? ` <span class="cbadge">${esc(info.stockEndType.toUpperCase())}</span>` : ''}</div>
      <div style="text-align:right"><b data-lp="${code}" data-k="p" style="font-size:20px">${won(price)}</b><div data-lp="${code}" data-k="c2" class="${updn(Q.pct)}" style="font-weight:700">${Q.chg != null ? (Q.chg > 0 ? '▲' : Q.chg < 0 ? '▼' : '') + won(Math.abs(Q.chg)) : ''} ${pct(Q.pct)}</div></div></div>
      <div class="muted" style="font-size:12px;margin-top:4px">${basis}${Q.valText ? ` · 거래대금 ${esc(Q.valText)}` : ''}${note ? `<br>⚠️ ${esc(note)}` : ''}</div>
      <div class="row wrap" style="margin-top:8px"><button class="btn small" id="s_watch" type="button">${inWatch ? '⭐ 관심 빼기' : '☆ 관심 추가'}</button><a class="btn small" href="#/bt/${code}">🧪 백테스트</a><a class="btn small" href="#/t/calc/${code}">🧮 계산기</a><a class="btn small" href="https://m.stock.naver.com/domestic/stock/${code}/total" target="_blank" rel="noopener">네이버에서 보기</a></div></div>

    <div id="s_warn"></div>
    <div id="s_lead"></div>
    <div class="card"><div class="chips">${CTF.map(([k, n]) => `<a class="chip${k === tf ? ' on' : ''}" href="#/c/${code}/${k}">${n}</a>`).join('')}</div>
      <canvas id="s_cv" class="chart" aria-label="캔들 차트"></canvas>
      <div class="legend"><span style="color:#E8A317">━ 5일</span><span style="color:#D64545">━ 20일</span><span style="color:#1F9D63">━ 60일</span><span style="color:#8E5CF0">━ 120일</span><span style="color:#888">┅ 볼린저</span><span style="color:#E8A317">▮ 매물대 최다</span></div>
      <div id="s_cvmsg" class="muted" style="font-size:12px"></div></div>

    ${RG.html(RG.calc(cs, Date.now()))}

    <div class="card scorecard ${G.cls}"><h2>🎯 진입 점수 <span class="muted" style="font-size:12px;font-weight:400">일봉 기준</span></h2>
      <div class="row" style="gap:14px;align-items:center">${scoreDot(adj, true)}<div><div style="font-size:22px;font-weight:800">${G.g}</div><div class="muted">${esc(G.note)}</div>
        <div style="font-size:13px;margin-top:2px">기술 ${T.score}점${F ? ` ${F.pts >= 0 ? '+' : '−'} 수급 ${Math.abs(F.pts)}점` : ''}</div></div></div>
      <div class="bars">${T.parts.map((p) => `<div class="bar"><div class="row spread" style="font-size:13px"><b>${p.cat}</b><span>${p.pts}/${p.max}</span></div><div class="track"><div class="fill ${p.good ? 'g' : p.pts / p.max < 0.35 ? 'b' : 'm'}" style="width:${(p.pts / p.max) * 100}%"></div></div><div class="muted" style="font-size:12px">${esc(p.text || '-')}</div></div>`).join('')}
        ${F ? `<div class="bar"><div class="row spread" style="font-size:13px"><b>수급(외국인·기관 5일)</b><span>${F.pts > 0 ? '+' : ''}${F.pts}</span></div><div class="muted" style="font-size:12px">${esc(F.text || '큰 변화 없음')}</div></div>` : ''}</div>
      <div class="probbox">${histText(H, 10)}${H5.n ? `<br>${histText(H5, 5, true)}` : ''}</div>
      ${conds.length ? `<div class="chips" style="flex-wrap:wrap;margin-top:8px">${conds.map((c) => `<span class="cbadge hit">✔ ${esc(KS.PRESETS[c].name)}</span>`).join('')}</div>` : ''}
      <details style="margin-top:8px"><summary class="muted">점수 읽는 법</summary><div class="muted" style="font-size:13px;line-height:1.6">추세 25 · 모멘텀 20 · 거래량 15 · 위치 20 · 위험 20 = 100점. 75↑ 강함 · 60↑ 관심 · 45↑ 중립 · 30↑ 약함 · 그 아래 위험.<br>‘과거 같은 점수대’는 이 종목이 지난 약 3년 동안 같은 10점 구간이었던 날들에서 N일 뒤 실제로 어땠는지 센 값입니다. 앞날을 보장하지 않습니다.</div></details></div>

    <div class="card"><h2>📋 분할 매수·매도 계획 <span class="muted" style="font-size:12px;font-weight:400">규칙 계산</span></h2>
      <div class="row"><label for="s_budget" style="margin:0;flex:none">투자금</label><input id="s_budget" type="number" inputmode="numeric" value="${budget}" style="flex:1"><span class="muted" style="flex:none">${wonT(budget)}</span></div>
      ${P.zone ? `<div class="zonebox zb">검토 구간 <b>${won(P.zone.low)} ~ ${won(P.zone.high)}원</b> (지금가 대비 ${pct((P.zone.high / price - 1) * 100, 1)}) · 근거 ${P.zone.kinds}가지 · 과거 반등 ${P.zone.prob}% · 신뢰도 ${esc(P.zone.grade)}<br><span class="muted" style="font-size:12px">${esc(P.zone.items.slice(0, 4).map((x) => x.label).filter(Boolean).join(' · '))}</span></div>` : '<div class="zonebox zb">아래쪽에 겹치는 지지 근거가 뚜렷하지 않아 ATR(하루 평균 변동) 기준으로 계산했습니다.</div>'}
      <h4>🟢 분할 매수 (40 / 30 / 30)</h4>${planTable(P.buys, true)}
      <div class="stopline">🛑 손절 <b>${won(P.stop)}원</b> (평균 단가 대비 ${pct(P.stopPct, 1)}) — 종가가 이 아래면 계획 취소</div>
      <h4>🔴 분할 매도 (40 / 30 / 30)</h4>${planTable(P.sells, false)}
      <div class="calcsum" style="margin-top:8px">평균 단가 약 <b>${won(P.avgReal || P.avg)}원</b>${P.shares ? ` · 모두 사면 ${P.shares.toLocaleString('ko-KR')}주 · ${won(P.cost)}원(남는 돈 ${won(P.left)}원)` : ''}<br>
        손익비 <b>${P.rr ? P.rr.toFixed(2) : '-'}</b>${P.shares ? ` · 손절 시 약 <b class="dn">−${won(P.lossAtStop)}원</b> · 목표 모두 닿으면 약 <b class="up">+${won(P.gainAll)}원</b>` : ''}<br>
        <span class="muted" style="font-size:12px">1차 목표에서 40% 정리한 뒤 남은 물량의 손절을 평균 단가로 올리는 방식(본전 지키기). 수수료 0.015%·세금 0.20% 반영.</span></div>
      <div class="muted" style="font-size:12px;margin-top:6px">⏱ 타이밍: 1차는 검토 구간에 들어오고 <b>양봉 마감</b>(종가가 시가보다 위)일 때, 2·3차는 더 내려와도 손절선 위에서 버틸 때만. 점수가 45점 아래이거나 코스피가 60일선 아래면 금액을 줄이는 게 보수적입니다.</div></div>

    <div id="s_ob"></div>
    <div id="s_alert"></div>
    <div class="card"><h2>📦 보유 중이라면 — 정리 점검</h2>
      <div class="row" style="gap:12px">${sellDot(SS.score)}<div style="font-size:14px">${SS.score >= 60 ? '<b>정리 신호가 많음</b> — 일부 이익 실현·손절 점검' : SS.score >= 35 ? '<b>주의</b> — 추세가 약해지는 조건이 있음' : '<b>보유 유지 쪽</b> — 큰 정리 신호 없음'}<div class="muted" style="font-size:12px">${esc(SS.why.join(' · ') || '해당 없음')}</div></div></div></div>

    <div class="card"><h2>📐 기술 지표</h2><div class="tblwrap"><table class="itbl">${indRows(cs, I).map((r) => `<tr><th>${r[0]}</th><td>${r[1]}</td><td class="muted">${esc(r[2])}</td></tr>`).join('')}</table></div></div>

    ${trend && trend.length ? `<div class="card"><h2>🏦 수급 (외국인·기관·개인 순매수, 주)</h2>${F ? `<div class="muted" style="font-size:13px;margin-bottom:6px">${esc(F.text)}${F.hold ? ` · 외국인 보유율 ${esc(F.hold)}` : ''}</div>` : ''}
      <div class="tblwrap"><table class="itbl num"><tr><th>날짜</th><th>종가</th><th>외국인</th><th>기관</th><th>개인</th></tr>${flatTrend(trend).slice(0, 10).map((x) => `<tr><td>${esc(+x.bizdate.slice(4, 6) + '/' + +x.bizdate.slice(6, 8))}</td><td>${closes.has(x.bizdate) ? won(closes.get(x.bizdate)) : '-'}</td>${['foreignerPureBuyQuant', 'organPureBuyQuant', 'individualPureBuyQuant'].map((k) => `<td class="${updn(numK(x[k]))}">${esc(x[k] || '-')}</td>`).join('')}</tr>`).join('')}</table></div></div>` : ''}

    ${info ? `<div class="card"><h2>🏢 기업 정보</h2>${companyHtml(info, price)}</div>` : ''}

    <div id="s_disc"></div>
    ${news && news.length ? `<div class="card"><h2>📰 종목 뉴스</h2>${newsList(news)}</div>` : ''}
    ${LEGAL}`;

  $('#s_watch').onclick = async () => { const w = await getWatch(); await KV.set('watch', inWatch ? w.filter((x) => x.code !== code) : [...w, { code, name }]); toast(inWatch ? '관심에서 뺐습니다' : '관심에 추가했습니다'); syncAlerts(true); render(); }; // render: 못 받으면 '다시 시도' 단추까지 보여 줌
  $('#s_budget').onchange = async (e) => { const v = Math.max(100000, Number(e.target.value) || 0); await KV.set('budget', v); render(); };

  stockExtras(code, name, P, price, live); // 호가·경고·공시·일정·알림(view-extra.js) — 늦게 와도 위 내용은 먼저 보임
  DAILY.stock($('#s_lead'), code).catch(() => {}); // RS·미너비니·CANSLIM(매일 계산)
  // 차트(선택한 봉)
  const cv = $('#s_cv');
  const draw = (c, label) => { if (!live()) return; drawKChart(cv, c); $('#s_cvmsg').textContent = `${label} · 최근 ${Math.min(c.length, 120)}봉 · 빨강=오름 파랑=내림`; };
  if (tf === 'day') draw(cs, '일봉');
  else {
    $('#s_cvmsg').textContent = '봉을 받는 중…';
    try {
      const c = tf === 'week' ? REG.weeks(toCs((await api('candles', { code, tf: 'week' }, 10 * 60e3)).cs), cs) : toCs((await api('minute', { code, n: tf.slice(1), days: tf === 'm5' ? 3 : tf === 'm60' ? 10 : 6 }, 60e3)).cs);
      if (c.length < 5) throw new Error('봉이 없습니다(장 시작 전·휴장일일 수 있음)');
      draw(c, CTF.find((x) => x[0] === tf)[1] + '봉');
    } catch (e) { if (live()) { $('#s_cvmsg').textContent = '⚠️ ' + e.message + ' — 일봉을 보여 줍니다'; drawKChart(cv, cs); } }
  }
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (live() && cv.isConnected) drawKChart(cv, cv._cs || cs); }, 200); }, { once: true });
}

const numK = (s) => Number(String(s ?? '').replace(/[,+%]/g, '')) || 0;
// 네이버 수급은 [{...}] 또는 [{items:[...]}] 형태가 섞여 올 수 있어 평평하게
function flatTrend(t) { if (!Array.isArray(t)) return []; return t[0] && Array.isArray(t[0].items) ? t.flatMap((x) => x.items) : t; }
function histText(H, fwd, small) {
  if (!H.n) return `<span class="muted">과거에 같은 점수대(${H.lo}~${H.hi - 1}점)였던 날이 없어 비교할 수 없습니다.</span>`;
  const few = H.n < 15;
  return `<span${small ? ' class="muted" style="font-size:13px"' : ''}>📊 과거 이 종목의 <b>기술 점수가 ${H.lo}~${H.hi - 1}점</b>이었던 <b>${H.n}번</b> 중 <b>${fwd}일 뒤 오른 비율 ${H.win.toFixed(0)}%</b> · 평균 ${pct(H.avg, 1)} · 가장 나빴을 때 ${pct(H.worst, 1)} · 가장 좋았을 때 ${pct(H.best, 1)}${few ? ' <b style="color:var(--red)">(횟수가 적어 믿기 어려움)</b>' : ''}</span>`;
}
const sellDot = (s) => `<span class="sdot big ${s >= 60 ? 'g-bad' : s >= 35 ? 'g-weak' : 'g-good'}">${s}</span>`;
function planTable(rows, buy) {
  const hasQ = rows.some((r) => r.q != null);
  return `<div class="tblwrap"><table class="itbl num plan"><tr><th>차수</th><th>가격</th><th>비율</th>${hasQ ? '<th>주식 수</th><th>금액</th>' : ''}${!buy && hasQ ? '<th>예상 손익</th>' : ''}</tr>
    ${rows.map((r, k) => `<tr><td><b>${k + 1}차</b></td><td><b>${won(r.p)}</b></td><td>${Math.round(r.w * 100)}%</td>${hasQ ? `<td>${(r.q || 0).toLocaleString('ko-KR')}</td><td>${wonT(r.amt)}</td>` : ''}${!buy && hasQ ? `<td class="${updn(r.pnl)}">${r.pnl >= 0 ? '+' : ''}${wonT(r.pnl)}</td>` : ''}</tr><tr class="why"><td colspan="6">${esc(r.why)}</td></tr>`).join('')}</table></div>`;
}
function indRows(cs, I) {
  const i = cs.length - 1, c = cs[i].c, f1 = (x) => (x == null ? '-' : x.toFixed(1)), S = I.S;
  const ma = (n) => (S[n][i] ? `${won(S[n][i])} (${pct((c / S[n][i] - 1) * 100, 1)})` : '-');
  const cloud = I.spanA[i] != null && I.spanB[i] != null ? (c > Math.max(I.spanA[i], I.spanB[i]) ? '구름 위(강세)' : c < Math.min(I.spanA[i], I.spanB[i]) ? '구름 아래(약세)' : '구름 안(방향 탐색)') : '-';
  const r = I.rsi[i], st = I.stK[i], cci = I.cci[i], mfi = I.mfi[i], adx = I.adx[i], vr = I.v20[i] ? cs[i].v / I.v20[i] : null;
  return [
    ['5일 평균', ma(5), '아주 짧은 흐름'], ['20일 평균', ma(20), '한 달 흐름 · 단기 지지/저항'], ['60일 평균', ma(60), '석 달(수급선) — 위면 중기 상승'], ['120일 평균', ma(120), '반년(경기선)'], ['240일 평균', ma(240), '1년 흐름'],
    ['이동평균 배열', S[5][i] > S[20][i] && S[20][i] > S[60][i] && S[60][i] > S[120][i] ? '정배열' : S[5][i] < S[20][i] && S[20][i] < S[60][i] ? '역배열' : '혼조', '정배열=상승 추세, 역배열=하락 추세'],
    ['RSI(14)', f1(r), r == null ? '' : r >= 70 ? '과열(많이 오름)' : r <= 30 ? '과매도(많이 내림)' : r >= 50 ? '오르는 힘 우세' : '내리는 힘 우세'],
    ['MACD 히스토그램', I.hist[i] == null ? '-' : won(I.hist[i]), I.hist[i] == null ? '' : I.hist[i] > 0 ? (I.hist[i] > I.hist[i - 1] ? '상승 힘 커지는 중' : '상승 힘 줄어드는 중') : I.hist[i] > I.hist[i - 1] ? '하락 힘 줄어드는 중' : '하락 힘 커지는 중'],
    ['스토캐스틱 %K/%D', `${f1(st)} / ${f1(I.stD[i])}`, st == null ? '' : st >= 80 ? '단기 과열' : st <= 20 ? '단기 바닥권' : st > I.stD[i] ? '%K가 위(단기 상승)' : '%K가 아래(단기 하락)'],
    ['Williams %R', f1(I.willR[i]), I.willR[i] == null ? '' : I.willR[i] > -20 ? '과매수' : I.willR[i] < -80 ? '과매도' : '중간'],
    ['CCI(20)', f1(cci), cci == null ? '' : cci > 100 ? '평균보다 많이 위' : cci < -100 ? '평균보다 많이 아래' : '보통'],
    ['MFI(14)', f1(mfi), mfi == null ? '' : mfi > 80 ? '돈이 많이 몰림(과열)' : mfi < 20 ? '돈이 많이 빠짐' : '보통'],
    ['ADX / +DI / −DI', `${f1(adx)} / ${f1(I.pdi[i])} / ${f1(I.mdi[i])}`, adx == null ? '' : `${adx >= 25 ? '추세 뚜렷' : adx < 15 ? '추세 약함(횡보)' : '추세 보통'} · ${I.pdi[i] > I.mdi[i] ? '오르는 쪽 우세' : '내리는 쪽 우세'}`],
    ['볼린저 밴드(20,2)', `${won(I.bbL[i])} ~ ${won(I.bbU[i])}`, I.pctB[i] == null ? '' : `%B ${(I.pctB[i] * 100).toFixed(0)} · 폭 ${f1(I.bbW[i])}%${I.pctB[i] > 1 ? ' · 상단 돌파' : I.pctB[i] < 0 ? ' · 하단 이탈' : ''}`],
    ['이격도(20일)', f1(I.disp20[i]), I.disp20[i] == null ? '' : I.disp20[i] >= 110 ? '20일선보다 많이 위(과열)' : I.disp20[i] <= 92 ? '20일선보다 많이 아래(과매도)' : '보통'],
    ['일목균형표', cloud, `전환선 ${won(I.tenkan[i])} · 기준선 ${won(I.kijun[i])}`],
    ['20일 거래량 평균가', won(I.vwap20[i]), I.vwap20[i] ? (c >= I.vwap20[i] ? '최근 산 사람들 평균보다 위(대체로 이익)' : '평균보다 아래(대체로 손실)') : ''],
    ['OBV', I.obv[i] > I.obv20[i] ? '20일 평균 위' : '20일 평균 아래', I.obv[i] > I.obv20[i] ? '오를 때 거래가 더 많음(매집 쪽)' : '내릴 때 거래가 더 많음'],
    ['거래량', vr == null ? '-' : vr.toFixed(2) + '배', '최근 20일 평균 대비'],
    ['ATR(14)', I.atr[i] ? `${won(I.atr[i])} (${((I.atr[i] / c) * 100).toFixed(1)}%)` : '-', '하루 평균 움직이는 폭 — 손절 폭 정할 때 씀'],
    ['52주 고가·저가', `${won(I.hi52[i])} / ${won(I.lo52[i])}`, I.hi52[i] ? `고가 대비 ${pct((c / I.hi52[i] - 1) * 100, 1)}` : ''],
  ];
}
function companyHtml(info, price) {
  const T = Object.fromEntries((info.totalInfos || []).map((x) => [x.code, x]));
  const pick = ['marketValue', 'per', 'cnsPer', 'pbr', 'eps', 'cnsEps', 'bps', 'dividendYieldRatio', 'dividend', 'foreignRate', 'highPriceOf52Weeks', 'lowPriceOf52Weeks'];
  const c = info.consensusInfo;
  const tgt = c && c.priceTargetMean ? numK(c.priceTargetMean) : null;
  const rec = c && c.recommMean ? Number(c.recommMean) : null;
  return `<div class="grid2 kv">${pick.filter((k) => T[k]).map((k) => `<div><div class="muted" style="font-size:12px">${esc(T[k].key)}</div><b>${esc(T[k].value)}</b></div>`).join('')}</div>
    ${tgt ? `<div class="zonebox zs" style="margin-top:8px">증권사 평균 목표가 <b>${won(tgt)}원</b> (지금가 대비 ${pct((tgt / price - 1) * 100, 1)})${rec ? ` · 투자의견 평균 ${rec.toFixed(2)}/5 (${rec >= 4 ? '매수 쪽' : rec >= 3 ? '중립~매수' : '중립 이하'})` : ''}${c.createDate ? ` · ${esc(c.createDate)} 기준` : ''}<br><span class="muted" style="font-size:12px">증권사 목표가는 자주 틀리고 대체로 낙관적입니다. 참고만.</span></div>` : ''}
    <div class="muted" style="font-size:12px;margin-top:6px">PER = 주가 ÷ 1주당 이익(낮을수록 이익 대비 쌈) · ‘추정’ 붙은 값은 증권사 예상치 · PBR = 주가 ÷ 1주당 순자산</div>`;
}
function newsList(news) {
  const items = news.flatMap((g) => (Array.isArray(g.items) ? g.items : [g])).slice(0, 12);
  return items.map((n) => `<a class="nrow" href="https://n.news.naver.com/mnews/article/${esc(n.officeId)}/${esc(n.articleId)}" target="_blank" rel="noopener"><div class="t">${esc(unent(n.title || n.titleFull || ''))}</div><div class="muted" style="font-size:12px">${esc(n.officeName || '')} · ${esc(fmtNewsTime(n.datetime))}</div></a>`).join('');
}

/* 캔들 차트(한국식: 빨강 오름·파랑 내림) + 이동평균 5·20·60·120 + 볼린저 + 매물대 */
function drawKChart(cv, all) {
  cv._cs = all;
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 340, H = cv.clientHeight || 300; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--muted') || '#66708A';
  const N = Math.min(120, all.length), cs = all.slice(-N), off = all.length - N;
  const vpW = Math.round(W * 0.16), axW = 52, plotW = W - vpW - axW, volH = H * 0.16, priceH = H - volH - 12;
  const c = all.map((k) => k.c), sma = (n) => c.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += c[k]; return s / n; }).slice(off);
  const m5 = sma(5), m20 = sma(20), m60 = sma(60), m120 = sma(120);
  const bb = all.map((_, i) => { if (i < 19) return null; let s = 0; for (let k = i - 19; k <= i; k++) s += c[k]; const m = s / 20; let v = 0; for (let k = i - 19; k <= i; k++) v += (c[k] - m) ** 2; const sd = Math.sqrt(v / 20); return [m - 2 * sd, m + 2 * sd]; }).slice(off);
  let lo = Math.min(...cs.map((k) => k.l)), hi = Math.max(...cs.map((k) => k.h));
  const pad = (hi - lo) * 0.05 || hi * 0.01; lo -= pad; hi += pad;
  const y = (p) => 4 + (1 - (p - lo) / (hi - lo)) * (priceH - 4), bw = plotW / N, x = (i) => i * bw + bw / 2;
  g.font = '10px sans-serif'; g.fillStyle = ink; g.strokeStyle = 'rgba(128,128,128,.15)'; g.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { const p = lo + ((hi - lo) * k) / 4; g.beginPath(); g.moveTo(0, y(p)); g.lineTo(plotW + vpW, y(p)); g.stroke(); g.fillText(won(p), plotW + vpW + 3, y(p) + 3); }
  // 매물대
  const vp = typeof LV !== 'undefined' ? LV.profile(cs, 40) : null;
  if (vp) {
    const mx = Math.max(...vp.bins);
    vp.bins.forEach((v, j) => { const p0 = vp.lo + vp.step * j, y0 = y(p0 + vp.step), y1 = y(p0), w = (v / mx) * (vpW - 4); g.fillStyle = j === vp.pocIdx ? 'rgba(232,163,23,.85)' : p0 >= vp.val - 1e-9 && p0 + vp.step <= vp.vah + 1e-9 ? 'rgba(91,146,240,.40)' : 'rgba(128,128,128,.25)'; g.fillRect(plotW + vpW - w, y0 + 0.5, w, Math.max(1, y1 - y0 - 1)); });
    g.strokeStyle = 'rgba(232,163,23,.8)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, y(vp.poc)); g.lineTo(plotW + vpW, y(vp.poc)); g.stroke(); g.setLineDash([]);
  }
  // 볼린저
  const line = (arr, color, w, dash) => { g.strokeStyle = color; g.lineWidth = w || 1.3; g.setLineDash(dash || []); g.beginPath(); let s = false; arr.forEach((v, i) => { if (v == null) { s = false; return; } if (!s) { g.moveTo(x(i), y(v)); s = true; } else g.lineTo(x(i), y(v)); }); g.stroke(); g.setLineDash([]); };
  line(bb.map((b) => (b ? b[0] : null)), 'rgba(136,136,136,.7)', 1, [2, 3]); line(bb.map((b) => (b ? b[1] : null)), 'rgba(136,136,136,.7)', 1, [2, 3]);
  // 거래량
  const vmax = Math.max(...cs.map((k) => k.v)) || 1;
  cs.forEach((k, i) => { g.fillStyle = k.c >= k.o ? 'rgba(214,69,69,.45)' : 'rgba(28,96,214,.45)'; const h = (k.v / vmax) * volH; g.fillRect(x(i) - bw * 0.35, H - h - 1, Math.max(1, bw * 0.7), h); });
  // 캔들
  cs.forEach((k, i) => { const col = k.c >= k.o ? '#D64545' : '#2F6FE0'; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(x(i), y(k.h)); g.lineTo(x(i), y(k.l)); g.stroke(); const t = y(Math.max(k.o, k.c)), b = y(Math.min(k.o, k.c)); g.fillRect(x(i) - bw * 0.35, t, Math.max(1, bw * 0.7), Math.max(1, b - t)); });
  line(m5, '#E8A317', 1.1); line(m20, '#D64545', 1.4); line(m60, '#1F9D63', 1.4); line(m120, '#8E5CF0', 1.4);
  // 날짜(처음·가운데·끝)
  g.fillStyle = ink; [0, Math.floor(N / 2), N - 1].forEach((i) => { const t = cs[i].t, d = new Date(t + 9 * 3600e3); const s = all.length && cs.length > 1 && cs[1].t - cs[0].t < 86400e3 ? `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` : `${String(d.getUTCFullYear()).slice(2)}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`; g.fillText(s, Math.min(Math.max(0, x(i) - 18), plotW - 50), priceH + 10); });
  // 현재가
  const L = cs[N - 1]; g.fillStyle = L.c >= L.o ? '#D64545' : '#2F6FE0'; g.fillRect(plotW + vpW, y(L.c) - 7, axW, 14); g.fillStyle = '#fff'; g.fillText(won(L.c), plotW + vpW + 3, y(L.c) + 3);
}
