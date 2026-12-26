/* 📏 보통 이만큼 움직인다 — 최근 60거래일의 흔들림으로 계산한 종가 범위와 지난 1년 채점 (공부용)
 * 오를지 내릴지는 말하지 않는다. 범위 = 기준 종가 × e^(±1.2816 × 하루 흔들림 × √며칠) → 10번 중 8번쯤 들도록 잡은 폭
 * 채점: 지난 1년의 날마다 '그날까지의 자료만'으로 같은 범위를 만들고, 며칠 뒤 실제 종가가 안에 들었는지 센다(뒷날 자료를 섞지 않음).
 * 검증(2026-12-26): 코스피·코스닥 240종목, 2021년부터 — 다음 날 85% · 5일 뒤 84% · 22일 뒤 82% 가 범위 안(tests가 아닌 실제 자료로 따로 셈).
 */
'use strict';

const RG = (() => {
  const Z = 1.2816, N = 60, YEAR = 250, LOG = 10;
  const HS = [[1, '다음 거래일', ''], [5, '5거래일 뒤', '약 1주'], [22, '22거래일 뒤', '약 한 달']];
  const kst = (t) => new Date(t + 9 * 3600e3);
  const day = (t) => kst(t).toISOString().slice(0, 10);

  // 마지막 봉이 아직 장이 끝나지 않은 오늘 봉인가
  function unfinished(cs, now, status) {
    const last = cs[cs.length - 1]; if (!last || day(last.t) !== day(now)) return false;
    const d = kst(now); return status === 'OPEN' || d.getUTCHours() * 100 + d.getUTCMinutes() < 1540;
  }
  // 끝난 봉만 남긴다: 장이 끝나지 않은 오늘 봉과 거래 정지일(거래량 0)은 뺀다
  const closed = (cs, now = Date.now(), status = '') => (unfinished(cs, now, status) ? cs.slice(0, -1) : cs).filter((k) => k.c > 0 && k.v !== 0);
  // i번째 봉까지의 최근 60일 하루 흔들림(수익률의 표준편차). 자료가 모자라거나 움직임이 없으면 null
  function sigma(c, i) {
    if (i < N) return null;
    let s = 0, s2 = 0;
    for (let k = i - N + 1; k <= i; k++) { const r = Math.log(c[k] / c[k - 1]); s += r; s2 += r * r; }
    const v = (s2 - (s * s) / N) / (N - 1);
    return v > 1e-12 ? Math.sqrt(v) : null;
  }
  // i번째 종가에서 본 h거래일 뒤 범위(호가 단위로 바깥쪽 맞춤 — 화면에 보이는 값 그대로 채점). 하루는 가격제한폭(±30%)을 넘지 않게
  function band(c, i, h) {
    const s = sigma(c, i); if (s == null) return null;
    const w = Z * s * Math.sqrt(h); let lo = KS.rnd(c[i] * Math.exp(-w), -1), hi = KS.rnd(c[i] * Math.exp(w), 1);
    if (h === 1) { lo = Math.max(lo, KS.rnd(c[i] * 0.7, 1)); hi = Math.min(hi, KS.rnd(c[i] * 1.3, -1)); }
    return { lo, hi };
  }
  const place = (b, x) => (x > b.hi ? 1 : x < b.lo ? -1 : 0); // 1 위로 벗어남 · 0 안 · -1 아래로 벗어남
  // 결과가 나온 최근 take번 채점
  function score(c, h, take = YEAR) {
    let n = 0, hit = 0, up = 0, dn = 0;
    for (let i = c.length - 1 - h; i >= N && n < take; i--) {
      const b = band(c, i, h); if (!b) continue;
      const p = place(b, c[i + h]); n++; if (p > 0) up++; else if (p < 0) dn++; else hit++;
    }
    return { n, hit, up, dn, rate: n ? (hit / n) * 100 : null };
  }
  // 최근 며칠의 '다음 거래일' 범위와 실제 종가
  function log(cs, c, take = LOG) {
    const out = [];
    for (let i = c.length - 2; i >= N && out.length < take; i--) { const b = band(c, i, 1); if (b) out.push({ t: cs[i + 1].t, lo: b.lo, hi: b.hi, c: c[i + 1], p: place(b, c[i + 1]) }); }
    return out;
  }
  function calc(cs, now = Date.now(), status = '') {
    const a = closed(cs, now, status), c = a.map((k) => k.c), i = c.length - 1;
    if (i < N || sigma(c, i) == null) return null;
    return { t: a[i].t, base: c[i], live: unfinished(cs, now, status), rows: HS.map(([h, name, sub]) => ({ h, name, sub, ...band(c, i, h), s: score(c, h) })), log: log(a, c) };
  }

  /* ── 화면 ── */
  const word = (s) => (s.n < 60 ? ['자료 적음', 'few'] : s.rate >= 75 ? ['잘 맞음', 'ok'] : s.rate >= 65 ? ['보통', 'mid'] : ['자주 벗어남', 'low']);
  function html(R) {
    if (!R) return `<div class="card"><h2>📏 보통 이만큼 움직인다</h2><div class="muted">거래된 날이 60일보다 적거나 가격이 움직이지 않아 계산할 수 없습니다.</div></div>`;
    const min = Math.min(...R.rows.map((r) => r.lo)), max = Math.max(...R.rows.map((r) => r.hi)), at = (x) => ((x - min) / (max - min)) * 100;
    const low = R.rows.filter((r) => word(r.s)[1] === 'low');
    return `<div class="card rgcard"><h2>📏 보통 이만큼 움직인다</h2>
      <div class="muted rgsub">${kDate(R.t)} 종가 <b>${won(R.base)}원</b>에서 본 범위<br>오를지 내릴지는 알 수 없습니다</div>
      ${R.rows.map((r) => { const [w, cls] = word(r.s), { lo, hi } = r; return `<div class="rgrow">
        <div class="rghead"><b>${r.name}</b>${r.sub ? ` <span class="muted">${r.sub}</span>` : ''}</div>
        <div class="rgnum"><span><b>${won(lo)}</b> <small class="dn">${pct((lo / R.base - 1) * 100, 1)}</small></span><span>~ <b>${won(hi)}원</b> <small class="up">${pct((hi / R.base - 1) * 100, 1)}</small></span></div>
        <div class="rgbar" aria-hidden="true"><i class="l" style="left:${at(r.lo).toFixed(1)}%;width:${(at(R.base) - at(r.lo)).toFixed(1)}%"></i><i class="h" style="left:${at(R.base).toFixed(1)}%;width:${(at(r.hi) - at(R.base)).toFixed(1)}%"></i><u style="left:${at(R.base).toFixed(1)}%"></u></div>
        <div class="rgscore"><span class="rgtag ${cls}">${w}</span> ${r.s.n ? `지난 ${r.s.n}번 중 <b>${r.s.hit}번(${r.s.rate.toFixed(0)}%)</b> 안에&nbsp;듦<br><span class="muted">위로 ${r.s.up}번 · 아래로 ${r.s.dn}번 벗어남</span>` : '<span class="muted">아직 채점할 날이 없습니다</span>'}</div></div>`; }).join('')}
      <div class="rgsub rgnote">⚠️ 시장이 급하게 움직일 때는 더 자주 벗어납니다.</div>
      ${low.length ? `<div class="rgwarn">이 종목은 ${low.map((r) => r.name).join('·')} 범위를 자주 벗어났습니다. 범위보다 더 크게 움직일 수 있다고 보세요.</div>` : ''}
      ${R.log.length ? `<details class="rglog"><summary>최근 ${R.log.length}일 채점 보기 <span class="muted">(안 ${R.log.filter((x) => x.p === 0).length}일 · 벗어남 ${R.log.filter((x) => x.p !== 0).length}일)</span></summary>
        <div class="tblwrap"><table class="itbl num"><tr><th>날짜</th><th>전날 만든 범위</th><th>실제 종가</th><th>결과</th></tr>${R.log.map((x) => `<tr><td>${kDate(x.t)}</td><td>${won(x.lo)} ~ ${won(x.hi)}</td><td>${won(x.c)}</td><td>${x.p === 0 ? '안' : x.p > 0 ? '<b class="up">▲ 위로</b>' : '<b class="dn">▼ 아래로</b>'}</td></tr>`).join('')}</table></div></details>` : ''}
      <details class="rglog"><summary>이 칸 읽는 법</summary><div class="muted rghelp">최근 60거래일 동안 하루에 얼마나 흔들렸는지로 계산합니다. AI 예측이 아닙니다.<br><b>10번 중 8번쯤</b> 이 안에서 끝나도록 잡은 폭이라, 2번쯤은 벗어나는 것이 정상입니다.<br>그날 <b>종가</b> 기준입니다. 중간에는 범위를 벗어났다가 돌아올 수 있습니다.<br>채점은 새 종가가 나올 때마다 다시 셉니다. 그날까지의 자료로 만든 범위를 뒷날 실제 종가와 비교합니다.<br>5일·22일 채점은 기간이 서로 겹쳐서, 횟수보다 믿음이 약합니다.<br>240종목을 2021년부터 시험했을 때는 다음 날 85%, 5일 뒤 84%, 22일 뒤 82%가 안에 들었습니다. 지금 상장된 종목만 시험했습니다.<br>상장폐지 종목까지 넣은 시가총액 상위 300종목을 2010~2026년 달마다 세어 보니, 한 달(21거래일) 뒤는 평균 81%가 들었지만 달마다 <b>32%~97%</b>로 크게 달랐습니다. 가장 낮았던 때는 2020년 2월 말에 만든 범위(3월 코로나 급락)입니다.${R.live ? '<br>장이 끝나지 않아 오늘 가격은 계산에서 뺐습니다.' : ''}</div></details></div>`;
  }

  return { Z, N, HS, closed, sigma, band, score, log, calc, html };
})();
