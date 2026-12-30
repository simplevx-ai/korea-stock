/* 🌐 시장 전체 카드 — 코스피·코스닥 지수·수급·상승/하락 종목 수·거래대금·프로그램, 해외(나스닥 선물·미국 지수·반도체·환율·유가·미 국채), 업종·테마
 * 항목마다 '좋음/주의/위험' 한 줄 해석(규칙 계산, 공부용 — 단정하지 않음). 실패하면 마지막으로 받은 내용을 그대로 보여 줌.
 */
'use strict';

const MK = (() => {
  const T = { good: ['좋음', 'lv-good'], warn: ['주의', 'lv-warn'], bad: ['위험', 'lv-bad'], info: ['참고', 'lv-info'] };
  const tag = (k) => `<span class="lvtag ${T[k][1]}">${T[k][0]}</span>`;
  const eok = (x) => (x == null ? '-' : `${x > 0 ? '+' : ''}${Math.abs(x) >= 10000 ? (x / 10000).toFixed(2) + '조' : Math.round(x).toLocaleString('ko-KR') + '억'}`);
  const num = (x, d = 2) => (x == null ? '-' : x.toLocaleString('ko-KR', { maximumFractionDigits: d }));

  // 지수 하나의 해석 줄들
  function idxLines(m, cs) {
    if (!m) return [];
    const L = [];
    const p = m.pct;
    L.push([p >= 1 ? 'good' : p <= -2.5 ? 'bad' : p <= -1 ? 'warn' : 'info', '지수 등락', `${num(m.close)} (${pct(p)})`, p >= 1 ? '크게 오른 날 — 다음 날 차익 매물도 같이 볼 것' : p <= -2.5 ? '크게 내린 날 — 신규 매수는 작게, 손절선 점검' : p <= -1 ? '약세 — 추격 매수보다 지지 확인' : '보통 범위']);
    const fi = (m.foreign || 0) + (m.inst || 0);
    if (m.foreign != null) L.push([m.foreign > 0 && m.inst > 0 ? 'good' : m.foreign < 0 && m.inst < 0 ? 'bad' : 'warn', '수급(외국인·기관)', `외국인 ${eok(m.foreign)} · 기관 ${eok(m.inst)} · 개인 ${eok(m.personal)}`,
      m.foreign > 0 && m.inst > 0 ? '외국인·기관 함께 순매수 — 지수에 우호적' : m.foreign < 0 && m.inst < 0 ? '외국인·기관 함께 순매도 — 개인만 받는 장은 오래가기 어려움' : fi > 0 ? '한쪽만 사는 중 — 방향 확인 필요' : '큰손 합계 순매도 — 반등은 짧을 수 있음']);
    if (m.rise != null && m.fall != null) { const r = m.rise / Math.max(1, m.rise + m.fall);
      L.push([r >= 0.6 ? 'good' : r <= 0.25 ? 'bad' : r <= 0.4 ? 'warn' : 'info', '오른 종목 비율', `상승 ${num(m.rise, 0)} · 하락 ${num(m.fall, 0)}${m.upper ? ` · 상한가 ${m.upper}` : ''}${m.lower ? ` · 하한가 ${m.lower}` : ''} (${Math.round(r * 100)}%)`,
        r >= 0.6 ? '대부분 종목이 오름 — 시장 전체가 강함' : r <= 0.25 ? '대부분 종목이 내림 — 지수보다 체감이 더 나쁨' : r <= 0.4 ? '내린 종목이 더 많음 — 일부 대형주만 오르는 장일 수 있음' : '고르게 섞임']); }
    if (m.programNonArb != null) L.push([m.programNonArb > 0 ? 'good' : 'warn', '프로그램(비차익)', eok(m.programNonArb), m.programNonArb > 0 ? '바구니(여러 종목 한꺼번에) 매수 우위 — 대형주에 우호적' : '바구니 매도 우위 — 대형주에 부담']);
    if (m.valueM) L.push(['info', '거래대금', `${(m.valueM / 1e6).toFixed(1)}조 원`, '평소보다 많으면 움직임에 힘이 실린 것(오늘 값만 표시)']);
    if (cs && cs.length > 130) {
      const I = KS.ind(cs), i = cs.length - 1, c = cs[i].c, s20 = I.S[20][i], s60 = I.S[60][i];
      const k = c > s20 && c > s60 ? 'good' : c < s20 && c < s60 ? 'bad' : 'warn';
      L.push([k, '추세(20·60일선)', `20일선 ${c >= s20 ? '위' : '아래'}(${pct((c / s20 - 1) * 100, 1)}) · 60일선 ${c >= s60 ? '위' : '아래'}(${pct((c / s60 - 1) * 100, 1)})`, k === 'good' ? '단기·중기 모두 상승 쪽' : k === 'bad' ? '단기·중기 모두 하락 쪽 — 반등은 짧게 볼 것' : '단기와 중기 방향이 엇갈림 — 전환 구간']);
    }
    return L;
  }
  // 해외·환율 해석
  function globLine(g) {
    if (!g || g.error || g.price == null) return null;
    const p = g.pct, v = `${num(g.price)} (${pct(p)})${g.delay && g.delay !== '실시간' ? ` · ${g.delay}` : ''}`;
    switch (g.key) {
      case 'nq': return [p >= 0.5 ? 'good' : p <= -1.5 ? 'bad' : p <= -0.5 ? 'warn' : 'info', `나스닥100 선물${g.month ? ` (${g.month.replace(/\.$/, '')}월물)` : ''}`, v, p >= 0.5 ? '미국 기술주 분위기 좋음 — 국내 반도체·IT에 우호적' : p <= -0.5 ? '미국 기술주 약세 — 국내 반도체·IT 시가가 약할 수 있음' : '큰 변화 없음'];
      case 'sox': return [p >= 1 ? 'good' : p <= -2 ? 'bad' : p <= -1 ? 'warn' : 'info', '미국 반도체(SOX)', v, '삼성전자·SK하이닉스 등 반도체 대형주와 같이 움직이는 경우가 많음'];
      case 'ixic': case 'inx': return [p >= 0.5 ? 'good' : p <= -1.5 ? 'bad' : p <= -0.5 ? 'warn' : 'info', g.name + '(전날 미국장)', v, p >= 0.5 ? '전날 미국장 강세' : p <= -0.5 ? '전날 미국장 약세' : '보통'];
      case 'usdkrw': return [p >= 0.5 ? 'warn' : p <= -0.3 ? 'good' : 'info', '원/달러 환율', `${num(g.price)}원 (${pct(p)})`, p >= 0.5 ? '원화 약세(환율 상승) — 외국인 매도 압력이 커지기 쉬움 · 수출주엔 일부 도움' : p <= -0.3 ? '원화 강세(환율 하락) — 외국인 매수에 우호적' : '큰 변화 없음'];
      case 'wti': return [Math.abs(p) >= 3 ? 'warn' : 'info', 'WTI 유가', `${num(g.price)}달러 (${pct(p)})`, p >= 3 ? '유가 급등 — 물가·금리 부담, 항공·화학엔 불리 · 정유엔 유리' : p <= -3 ? '유가 급락 — 경기 걱정 신호일 수도 · 항공엔 유리' : '보통'];
      case 'us10y': return [g.chg >= 0.07 ? 'warn' : g.chg <= -0.07 ? 'good' : 'info', '미 국채 10년 금리', `${g.price.toFixed(3)}% (${g.chg >= 0 ? '+' : ''}${(g.chg * 100).toFixed(1)}bp)`, g.chg >= 0.07 ? '금리 급등 — 성장주·고평가주에 부담' : g.chg <= -0.07 ? '금리 하락 — 성장주에 우호적' : '보통'];
      default: return null;
    }
  }
  const row = (l) => `<div class="mkrow">${tag(l[0])}<div class="mkbody"><div class="row spread"><b>${esc(l[1])}</b><span class="mkval">${esc(l[2])}</span></div><div class="muted" style="font-size:12px">${esc(l[3])}</div></div></div>`;
  function summary(lines) {
    const c = { good: 0, warn: 0, bad: 0 }; lines.forEach((l) => { if (c[l[0]] != null) c[l[0]]++; });
    const mood = c.bad >= 3 || c.bad > c.good ? ['bad', '조심할 신호가 많은 장'] : c.good >= c.warn + c.bad + 2 ? ['good', '우호적인 신호가 많은 장'] : ['warn', '좋고 나쁜 신호가 섞인 장'];
    return { c, mood };
  }

  // 전체 카드
  function card(M, kp, kq) {
    const kL = idxLines(M.kospi, kp), qL = idxLines(M.kosdaq, kq), gL = M.global.map(globLine).filter(Boolean);
    const S = summary([...kL, ...qL, ...gL]);
    const sec = (arr, up) => arr.map((x) => `<button class="secchip ${up ? 'up' : 'dn'}" type="button" data-grp="industry:${x.no}" data-name="${esc(x.name)}">${esc(x.name)} <b>${pct(x.pct, 1)}</b></button>`).join('');
    const biz = M.kospi && M.kospi.bizdate ? `${+M.kospi.bizdate.slice(4, 6)}/${+M.kospi.bizdate.slice(6, 8)}` : '';
    return `<div class="card mkcard"><div class="row spread"><h2 style="margin:0">🌐 시장 전체</h2><span class="muted" style="font-size:12px">${kTime(Date.parse(M.at))} 기준</span></div>
      <div class="mksum ${'lv-' + S.mood[0]}"><b>${S.mood[1]}</b> · 좋음 ${S.c.good} · 주의 ${S.c.warn} · 위험 ${S.c.bad}<div style="font-size:12px;font-weight:400;opacity:.85">아래 항목을 규칙으로 센 결과입니다. 방향을 정해 주지 않습니다.</div></div>
      <h4>🇰🇷 코스피 ${M.kospi && inSession(M.kospi.status) ? '<span class="cbadge hit">장중</span>' : ''}</h4>${kL.map(row).join('') || '<div class="muted">못 받음</div>'}
      <h4>🇰🇷 코스닥</h4>${qL.map(row).join('') || '<div class="muted">못 받음</div>'}
      <h4>🌎 해외·환율 (밤사이 미국장)</h4>${gL.map(row).join('') || '<div class="muted">못 받음</div>'}
      <h4>🏭 업종 (${M.sectorCount}개 중)</h4><div class="muted" style="font-size:12px">강한 업종</div><div class="secwrap">${sec(M.sectorsUp, true)}</div>
      <div class="muted" style="font-size:12px;margin-top:6px">약한 업종</div><div class="secwrap">${sec(M.sectorsDown, false)}</div>
      ${M.themes && M.themes.length ? `<div class="muted" style="font-size:12px;margin-top:6px">강한 테마</div><div class="secwrap">${M.themes.slice(0, 6).map((x) => `<button class="secchip up" type="button" data-grp="theme:${x.no}" data-name="${esc(x.name)}">${esc(x.name)} <b>${pct(x.pct, 1)}</b></button>`).join('')}</div>` : ''}
      <div id="mk_grp"></div>
      <div class="muted" style="font-size:11px;margin-top:8px">수급·프로그램 단위: 억 원${biz ? ` · ${biz} 집계` : ''} · 나스닥 선물·유가는 10분 지연 · 업종을 누르면 그 업종 종목</div></div>`;
  }
  function bindGroups(host) {
    host.querySelectorAll('[data-grp]').forEach((b) => (b.onclick = async () => {
      const [kind, no] = b.dataset.grp.split(':'), box = host.querySelector('#mk_grp');
      host.querySelectorAll('.secchip').forEach((x) => x.classList.toggle('sel', x === b));
      box.innerHTML = loading(`${b.dataset.name} 종목을 받는 중…`);
      try {
        const d = await api('group', { kind, no, size: 30 }, 120e3); if (!b.classList.contains('sel')) return; // 그사이 다른 업종을 누름
        box.innerHTML = `<div class="card" style="margin:8px 0 0;padding:10px"><b>${esc(b.dataset.name)}</b> <span class="muted" style="font-size:12px">등락률 순 · 누르면 분석</span>${d.items.slice(0, 15).map((x) => `<a class="row spread srow" href="#/c/${x.code}"><span>${esc(x.name)} <span class="muted" style="font-size:12px">${x.code}</span></span><span><b>${won(x.price)}</b> <span class="${updn(x.pct)}">${pct(x.pct)}</span></span></a>`).join('')}</div>`;
      } catch (e) { if (b.classList.contains('sel')) box.innerHTML = errBox(e); }
    }));
  }
  // 스캐너 위 한 줄 요약
  function strip(M) {
    const kp = M.kospi, kq = M.kosdaq, nq = M.global.find((g) => g.key === 'nq'), fx = M.global.find((g) => g.key === 'usdkrw');
    const L = [...idxLines(kp), ...idxLines(kq), ...M.global.map(globLine).filter(Boolean)], S = summary(L);
    return `<a class="mkstrip ${'lv-' + S.mood[0]}" href="#/n"><b>🌐 ${esc(S.mood[1])}</b> <span>코스피 ${kp ? pct(kp.pct) : '-'} · 코스닥 ${kq ? pct(kq.pct) : '-'}${kp && kp.foreign != null ? ` · 외국인 ${eok(kp.foreign)}` : ''}${nq && nq.pct != null ? ` · 나스닥선물 ${pct(nq.pct)}` : ''}${fx && fx.price ? ` · 환율 ${num(fx.price)}` : ''}</span> <span class="muted">자세히 ›</span></a>`;
  }
  return { card, bindGroups, strip };
})();

// 마지막으로 받은 시장 정보(실패하면 이걸 보여 줌)
async function getMarket() {
  try { const d = await api('market', {}, 60e3); KV.set('lastMarket', d); return { d, stale: false }; }
  catch (e) { const d = await KV.get('lastMarket', null); if (d) return { d, stale: true, err: e }; throw e; }
}
