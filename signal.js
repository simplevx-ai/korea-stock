/* 한국 주식 스캐너 — 지표·진입 점수·분할 매수/매도 계획 (계산만, 화면·네트워크·주문 없음)
 * 점수는 정해 둔 규칙으로 센 값이고 매수·매도 추천이 아니다(공부용). 같은 데이터면 늘 같은 결과.
 * 봉: 오래된 것부터 [{t, o, h, l, c, v}]
 */
'use strict';

const KS = (() => {
  const ok = (...xs) => xs.every((x) => x != null && Number.isFinite(x));
  const smaA = (a, n) => { const o = a.map(() => null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
  const emaA = (a, n) => { const o = a.map(() => null), k = 2 / (n + 1); let e = null; for (let i = 0; i < a.length; i++) { if (i === n - 1) { let s = 0; for (let j = 0; j < n; j++) s += a[j]; e = s / n; o[i] = e; } else if (i >= n) { e = a[i] * k + e * (1 - k); o[i] = e; } } return o; };
  const hhA = (a, n) => a.map((_, i) => (i < n - 1 ? null : Math.max(...a.slice(i - n + 1, i + 1))));
  const llA = (a, n) => a.map((_, i) => (i < n - 1 ? null : Math.min(...a.slice(i - n + 1, i + 1))));

  /* 모든 지표(봉마다) */
  function ind(cs) {
    const c = cs.map((k) => k.c), h = cs.map((k) => k.h), l = cs.map((k) => k.l), v = cs.map((k) => k.v), n = cs.length;
    const S = { 5: smaA(c, 5), 10: smaA(c, 10), 20: smaA(c, 20), 60: smaA(c, 60), 120: smaA(c, 120), 240: smaA(c, 240) };
    const e12 = emaA(c, 12), e26 = emaA(c, 26), macd = c.map((_, i) => (ok(e12[i], e26[i]) ? e12[i] - e26[i] : null));
    const sigRaw = emaA(macd.map((x) => (x == null ? 0 : x)), 9), sig = macd.map((x, i) => (x == null || i < 34 ? null : sigRaw[i])), hist = macd.map((x, i) => (ok(x, sig[i]) ? x - sig[i] : null));
    // RSI(14) 와일더
    const rsi = c.map(() => null); { let g = 0, d = 0; for (let i = 1; i < n; i++) { const ch = c[i] - c[i - 1], up = Math.max(ch, 0), dn = Math.max(-ch, 0); if (i <= 14) { g += up; d += dn; if (i === 14) { g /= 14; d /= 14; rsi[i] = d === 0 ? 100 : 100 - 100 / (1 + g / d); } } else { g = (g * 13 + up) / 14; d = (d * 13 + dn) / 14; rsi[i] = d === 0 ? 100 : 100 - 100 / (1 + g / d); } } }
    // ATR(14)·ADX(14)
    const tr = cs.map((k, i) => (i ? Math.max(k.h - k.l, Math.abs(k.h - c[i - 1]), Math.abs(k.l - c[i - 1])) : k.h - k.l));
    const atr = c.map(() => null), adx = c.map(() => null), pdi = c.map(() => null), mdi = c.map(() => null);
    { let a = 0, p = 0, m = 0, dxs = [], ax = null; for (let i = 1; i < n; i++) { const up = h[i] - h[i - 1], dn = l[i - 1] - l[i], pdm = up > dn && up > 0 ? up : 0, mdm = dn > up && dn > 0 ? dn : 0;
      if (i <= 14) { a += tr[i]; p += pdm; m += mdm; if (i === 14) atr[i] = a / 14; } else { a = a - a / 14 + tr[i]; p = p - p / 14 + pdm; m = m - m / 14 + mdm; atr[i] = (atr[i - 1] * 13 + tr[i]) / 14; }
      if (i >= 14 && a > 0) { pdi[i] = (100 * p) / a; mdi[i] = (100 * m) / a; const dx = pdi[i] + mdi[i] ? (100 * Math.abs(pdi[i] - mdi[i])) / (pdi[i] + mdi[i]) : 0; dxs.push(dx); if (dxs.length === 14) ax = dxs.reduce((s, x) => s + x, 0) / 14; else if (dxs.length > 14) ax = (ax * 13 + dx) / 14; if (ax != null) adx[i] = ax; } } }
    // 볼린저(20,2)
    const bbU = c.map(() => null), bbL = c.map(() => null), bbW = c.map(() => null), pctB = c.map(() => null);
    for (let i = 19; i < n; i++) { const m = S[20][i]; let s = 0; for (let k = i - 19; k <= i; k++) s += (c[k] - m) ** 2; const sd = Math.sqrt(s / 20); bbU[i] = m + 2 * sd; bbL[i] = m - 2 * sd; bbW[i] = m ? (4 * sd) / m * 100 : null; pctB[i] = bbU[i] > bbL[i] ? (c[i] - bbL[i]) / (bbU[i] - bbL[i]) : null; }
    // 스토캐스틱(14,3,3)
    const hh14 = hhA(h, 14), ll14 = llA(l, 14), kRaw = c.map((x, i) => (ok(hh14[i], ll14[i]) && hh14[i] > ll14[i] ? ((x - ll14[i]) / (hh14[i] - ll14[i])) * 100 : null));
    const stK = smaA(kRaw.map((x) => (x == null ? 0 : x)), 3).map((x, i) => (i < 15 ? null : x)), stD = smaA(stK.map((x) => (x == null ? 0 : x)), 3).map((x, i) => (i < 17 ? null : x));
    const willR = kRaw.map((x) => (x == null ? null : x - 100));
    // CCI(20)
    const tp = cs.map((k) => (k.h + k.l + k.c) / 3), tpS = smaA(tp, 20), cci = tp.map((x, i) => { if (tpS[i] == null) return null; let md = 0; for (let k = i - 19; k <= i; k++) md += Math.abs(tp[k] - tpS[i]); md /= 20; return md ? (x - tpS[i]) / (0.015 * md) : 0; });
    // MFI(14)
    const mfi = c.map(() => null); for (let i = 14; i < n; i++) { let pos = 0, neg = 0; for (let k = i - 13; k <= i; k++) { const f = tp[k] * v[k]; if (tp[k] > tp[k - 1]) pos += f; else if (tp[k] < tp[k - 1]) neg += f; } mfi[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg); }
    // OBV
    const obv = []; c.forEach((x, i) => obv.push(i ? obv[i - 1] + (x > c[i - 1] ? v[i] : x < c[i - 1] ? -v[i] : 0) : 0)); const obv20 = smaA(obv, 20);
    // 일목균형표(9·26·52) — 선행스팬은 26봉 앞으로 그리지만, 오늘 판단에는 26봉 전에 계산된 값(=오늘 위치의 구름)을 씀
    const mid = (n2, i) => (i < n2 - 1 ? null : (Math.max(...h.slice(i - n2 + 1, i + 1)) + Math.min(...l.slice(i - n2 + 1, i + 1))) / 2);
    const tenkan = c.map((_, i) => mid(9, i)), kijun = c.map((_, i) => mid(26, i));
    const spanA = c.map((_, i) => (i >= 26 && ok(tenkan[i - 26], kijun[i - 26]) ? (tenkan[i - 26] + kijun[i - 26]) / 2 : null)), spanB = c.map((_, i) => (i >= 26 ? mid(52, i - 26) : null));
    // 20일 거래량 가중 평균가(VWAP 20)·거래량 비율
    const vwap20 = c.map((_, i) => { if (i < 19) return null; let pv = 0, vv = 0; for (let k = i - 19; k <= i; k++) { pv += tp[k] * v[k]; vv += v[k]; } return vv ? pv / vv : null; });
    const v20 = v.map((_, i) => { if (i < 20) return null; let s = 0; for (let k = i - 20; k < i; k++) s += v[k]; return s / 20; }); // 이번 봉 제외
    const hi52 = hhA(h, Math.min(250, n)).map((x, i) => (i < 60 ? null : Math.max(...h.slice(Math.max(0, i - 249), i + 1)))), lo52 = l.map((_, i) => (i < 60 ? null : Math.min(...l.slice(Math.max(0, i - 249), i + 1))));
    const disp20 = c.map((x, i) => (S[20][i] ? (x / S[20][i]) * 100 : null)); // 이격도
    return { c, S, macd, sig, hist, rsi, atr, adx, pdi, mdi, bbU, bbL, bbW, pctB, stK, stD, willR, cci, mfi, obv, obv20, tenkan, kijun, spanA, spanB, vwap20, v20, hi52, lo52, disp20 };
  }

  /* 점수(0~100): 기술 지표만. 수급(외국인·기관)이 있으면 따로 더한다 */
  function techScore(cs, I, i) {
    const k = cs[i], c = k.c, S = I.S, parts = [];
    const add = (cat, pts, max, text, good) => parts.push({ cat, pts, max, text, good });
    // ① 추세 25점
    { let p = 0; const t = [];
      if (ok(S[20][i], S[60][i], S[120][i])) { if (S[5][i] > S[20][i] && S[20][i] > S[60][i] && S[60][i] > S[120][i]) { p += 10; t.push('이동평균 정배열(5>20>60>120)'); } else if (S[5][i] < S[20][i] && S[20][i] < S[60][i]) { t.push('역배열(하락 추세)'); } else { p += 4; t.push('이동평균 혼조'); } }
      if (ok(S[60][i]) && c > S[60][i]) { p += 6; t.push('종가가 60일선 위'); }
      if (ok(S[20][i], S[20][i - 5]) && S[20][i] > S[20][i - 5]) { p += 5; t.push('20일선이 오르는 중'); }
      if (ok(I.spanA[i], I.spanB[i]) && c > Math.max(I.spanA[i], I.spanB[i])) { p += 4; t.push('일목 구름 위'); } else if (ok(I.spanA[i], I.spanB[i]) && c < Math.min(I.spanA[i], I.spanB[i])) t.push('일목 구름 아래');
      add('추세', Math.min(25, p), 25, t.join(' · '), p >= 15); }
    // ② 모멘텀 20점
    { let p = 0; const t = []; const r = I.rsi[i];
      if (ok(r)) { if (r >= 45 && r <= 68) { p += 7; t.push(`RSI ${r.toFixed(0)} 건강한 구간`); } else if (r < 30) { p += 4; t.push(`RSI ${r.toFixed(0)} 과매도(반등 여지·약세 신호 겸함)`); } else if (r > 75) { t.push(`RSI ${r.toFixed(0)} 과열`); } else { p += 3; t.push(`RSI ${r.toFixed(0)}`); } }
      if (ok(I.hist[i], I.hist[i - 1])) { if (I.hist[i] > 0 && I.hist[i] > I.hist[i - 1]) { p += 7; t.push('MACD 상승 힘 커짐'); } else if (I.hist[i] > 0) { p += 4; t.push('MACD 양수'); } else if (I.hist[i] > I.hist[i - 1]) { p += 3; t.push('MACD 음수지만 회복 중'); } else t.push('MACD 하락 힘'); }
      if (ok(I.stK[i], I.stD[i], I.stK[i - 1], I.stD[i - 1]) && I.stK[i] > I.stD[i] && I.stK[i - 1] <= I.stD[i - 1] && I.stK[i] < 50) { p += 6; t.push('스토캐스틱 낮은 곳 골든크로스'); } else if (ok(I.stK[i]) && I.stK[i] > I.stD[i]) { p += 3; t.push('스토캐스틱 %K>%D'); }
      add('모멘텀', Math.min(20, p), 20, t.join(' · '), p >= 12); }
    // ③ 거래량 15점
    { let p = 0; const t = []; const vr = ok(I.v20[i]) && I.v20[i] ? k.v / I.v20[i] : null;
      if (vr != null) { if (vr >= 2 && c > k.o) { p += 8; t.push(`양봉 거래량 ${vr.toFixed(1)}배 급증`); } else if (vr >= 1.2 && c > k.o) { p += 5; t.push(`양봉 거래량 ${vr.toFixed(1)}배`); } else if (vr >= 2 && c < k.o) t.push(`음봉 거래량 ${vr.toFixed(1)}배(매도 압력)`); else { p += 2; t.push(`거래량 평균의 ${vr.toFixed(1)}배`); } }
      if (ok(I.obv20[i]) && I.obv[i] > I.obv20[i]) { p += 4; t.push('OBV가 20일 평균 위(매집 쪽)'); }
      if (ok(I.mfi[i])) { if (I.mfi[i] >= 50 && I.mfi[i] <= 80) { p += 3; t.push(`MFI ${I.mfi[i].toFixed(0)}`); } else if (I.mfi[i] > 80) t.push(`MFI ${I.mfi[i].toFixed(0)} 과열`); }
      add('거래량', Math.min(15, p), 15, t.join(' · '), p >= 9); }
    // ④ 위치 20점: 지지 근처·52주 위치·볼린저
    { let p = 0; const t = [];
      if (ok(I.pctB[i])) { if (I.pctB[i] <= 0.25) { p += 6; t.push('볼린저 하단 근처'); } else if (I.pctB[i] >= 1) t.push('볼린저 상단 돌파(과열 또는 강세 돌파)'); else { p += 3; t.push(`볼린저 %B ${(I.pctB[i] * 100).toFixed(0)}`); } }
      if (ok(I.vwap20[i])) { if (c >= I.vwap20[i]) { p += 5; t.push('20일 거래량 평균가 위'); } else t.push('20일 거래량 평균가 아래'); }
      if (ok(I.hi52[i], I.lo52[i]) && I.hi52[i] > I.lo52[i]) { const pos = (c - I.lo52[i]) / (I.hi52[i] - I.lo52[i]); if (pos >= 0.9) { p += 5; t.push('52주 고가 근처(신고가 도전)'); } else if (pos <= 0.2) { p += 3; t.push('52주 저가 근처'); } else { p += 2; t.push(`52주 범위 ${Math.round(pos * 100)}% 위치`); } }
      if (ok(I.disp20[i])) { if (I.disp20[i] <= 92) { p += 4; t.push(`이격도 ${I.disp20[i].toFixed(0)} 과매도`); } else if (I.disp20[i] >= 112) t.push(`이격도 ${I.disp20[i].toFixed(0)} 과열`); else p += 2; }
      add('위치', Math.min(20, p), 20, t.join(' · '), p >= 12); }
    // ⑤ 위험 20점(낮을수록 감점)
    { let p = 20; const t = [];
      const atrP = ok(I.atr[i]) ? (I.atr[i] / c) * 100 : null;
      if (atrP != null) { if (atrP > 7) { p -= 8; t.push(`하루 평균 변동 ${atrP.toFixed(1)}%(매우 큼)`); } else if (atrP > 4.5) { p -= 4; t.push(`하루 평균 변동 ${atrP.toFixed(1)}%`); } else t.push(`하루 평균 변동 ${atrP.toFixed(1)}%`); }
      if (ok(I.rsi[i]) && I.rsi[i] > 78) { p -= 5; t.push('단기 과열'); }
      if (ok(I.disp20[i]) && I.disp20[i] > 118) { p -= 4; t.push('20일선과 너무 멀어짐'); }
      if (Math.abs((c / cs[i - 1].c - 1) * 100) >= 25) { p -= 5; t.push('하루 25% 넘게 움직임(상·하한가 근처)'); }
      if (ok(I.adx[i]) && I.adx[i] < 15) { p -= 2; t.push(`ADX ${I.adx[i].toFixed(0)} 추세 약함`); }
      add('위험', Math.max(0, p), 20, t.join(' · '), p >= 14); }
    const total = parts.reduce((s, x) => s + x.pts, 0);
    return { score: Math.round(total), parts };
  }

  const grade = (s) => (s >= 75 ? { g: '강함', cls: 'g-strong', note: '조건이 많이 맞음' } : s >= 60 ? { g: '관심', cls: 'g-good', note: '좋은 조건이 더 많음' } : s >= 45 ? { g: '중립', cls: 'g-mid', note: '좋고 나쁨이 섞임' } : s >= 30 ? { g: '약함', cls: 'g-weak', note: '불리한 조건이 많음' } : { g: '위험', cls: 'g-bad', note: '하락 추세·위험 신호가 많음' });

  /* 과거 같은 점수대에서 N일 뒤 결과(이 종목 자신의 과거) */
  function history(cs, I, nowScore, fwd) {
    fwd = fwd || 10;
    const lo = Math.floor(nowScore / 10) * 10, hi = lo + 10, res = [];
    for (let i = 130; i < cs.length - fwd; i++) { const s = techScore(cs, I, i).score; if (s >= lo && s < hi) res.push((cs[i + fwd].c / cs[i].c - 1) * 100); }
    if (!res.length) return { n: 0, lo, hi, fwd };
    const up = res.filter((x) => x > 0).length, avg = res.reduce((s, x) => s + x, 0) / res.length, sorted = [...res].sort((a, b) => a - b);
    return { n: res.length, lo, hi, fwd, win: (up / res.length) * 100, avg, med: sorted[Math.floor(sorted.length / 2)], worst: sorted[0], best: sorted[sorted.length - 1] };
  }

  /* 수급 점수(최대 ±10): 외국인·기관 최근 5일 순매수 */
  function flowScore(trend) {
    if (!trend || !trend.length) return null;
    const n = (s) => Number(String(s || '0').replace(/[,+]/g, '')) || 0;
    const d5 = trend.slice(0, 5), f5 = d5.reduce((s, x) => s + n(x.foreignerPureBuyQuant), 0), o5 = d5.reduce((s, x) => s + n(x.organPureBuyQuant), 0), p5 = d5.reduce((s, x) => s + n(x.individualPureBuyQuant), 0);
    const fDays = d5.filter((x) => n(x.foreignerPureBuyQuant) > 0).length, oDays = d5.filter((x) => n(x.organPureBuyQuant) > 0).length;
    let pts = 0; const t = [];
    if (f5 > 0) { pts += fDays >= 4 ? 5 : 3; t.push(`외국인 5일 순매수(${fDays}일 매수)`); } else if (f5 < 0) { pts -= fDays <= 1 ? 5 : 3; t.push(`외국인 5일 순매도(${5 - fDays}일 매도)`); }
    if (o5 > 0) { pts += oDays >= 4 ? 5 : 3; t.push(`기관 5일 순매수(${oDays}일 매수)`); } else if (o5 < 0) { pts -= oDays <= 1 ? 5 : 3; t.push(`기관 5일 순매도`); }
    if (f5 > 0 && o5 > 0) t.push('외국인·기관 쌍끌이 매수');
    return { pts, text: t.join(' · '), f5, o5, p5, fDays, oDays, hold: trend[0] && trend[0].foreignerHoldRatio };
  }

  /* 호가 단위(2023 개편 기준, 코스피·코스닥 같음) */
  const tick = (p) => (p < 2000 ? 1 : p < 5000 ? 5 : p < 20000 ? 10 : p < 50000 ? 50 : p < 200000 ? 100 : p < 500000 ? 500 : 1000);
  const rnd = (p, dir) => { const t = tick(p); return dir < 0 ? Math.floor(p / t) * t : dir > 0 ? Math.ceil(p / t) * t : Math.round(p / t) * t; };

  /* 분할 매수·매도 계획: 검토 구간(ZoneMath)·저항·ATR 기준. budget(원)이 있으면 주식 수·금액까지 */
  function plan(cs, I, opts) {
    opts = opts || {};
    const i = cs.length - 1, p = cs[i].c, atr = I.atr[i] || p * 0.03;
    let zone = null;
    try { const zr = ZoneMath.analyze(cs, { tf: 'day' }); if (!zr.error && zr.zones && zr.zones.length) zone = zr.zones.filter((z) => z.low <= p * 1.01).sort((a, b) => b.score - a.score)[0] || null; } catch (e) { zone = null; }
    // 매수 검토: 구간이 있으면 구간 위·가운데·아래, 없으면 지금가·−0.5ATR·−1ATR
    const top = zone ? Math.min(p, zone.high) : p, bot = zone ? zone.low : p - atr;
    const buys = [{ p: rnd(top, -1), w: 0.4, why: zone ? '검토 구간 윗부분(먼저 조금)' : '지금 가격 근처' }, { p: rnd((top + bot) / 2, -1), w: 0.3, why: '구간 가운데(내려오면 추가)' }, { p: rnd(bot, -1), w: 0.3, why: '구간 아랫부분(마지막 추가)' }];
    const avg = buys.reduce((s, b) => s + b.p * b.w, 0);
    const stop = rnd(Math.min(bot - atr * 0.8, ...buys.map((b) => b.p)) , -1);
    // 저항(위쪽 매물·스윙 고점·52주 고가)
    const res = [];
    try { ZoneMath.swingHighs(cs.slice(-160), 3).forEach((x) => { if (x.p > p * 1.01) res.push(x.p); }); } catch (e) { /* 없음 */ }
    if (I.hi52[i] && I.hi52[i] > p * 1.01) res.push(I.hi52[i]);
    if (I.bbU[i] && I.bbU[i] > p * 1.01) res.push(I.bbU[i]);
    res.sort((a, b) => a - b);
    const R = avg - stop;
    const t1 = rnd(Math.max(res[0] || 0, avg + R * 1.2), 1), t2 = rnd(Math.max(res.find((x) => x > t1 * 1.01) || 0, avg + R * 2), 1), t3 = rnd(Math.max(res.find((x) => x > t2 * 1.01) || 0, avg + R * 3), 1);
    const sells = [{ p: t1, w: 0.4, why: '1차 목표(가까운 저항) — 40% 정리, 손절을 평균 단가로 올림' }, { p: t2, w: 0.3, why: '2차 목표(평균 단가 + 위험의 2배) — 30% 정리' }, { p: t3, w: 0.3, why: '3차 목표(위쪽 큰 저항·위험의 3배) — 나머지, 또는 20일선 이탈까지 들고 가기' }];
    const out = { price: p, atr, zone, buys, sells, stop, avg, rr: R > 0 ? (sells.reduce((s, x) => s + (x.p - avg) * x.w, 0)) / R : null, stopPct: ((stop / avg) - 1) * 100 };
    if (opts.budget > 0) {
      const fee = (opts.fee ?? 0.015) / 100, tax = (opts.tax ?? 0.2) / 100;
      let left = opts.budget, sh = 0, cost = 0;
      out.buys = buys.map((b) => { const q = Math.floor((opts.budget * b.w) / (b.p * (1 + fee))); sh += q; cost += q * b.p * (1 + fee); left -= q * b.p * (1 + fee); return { ...b, q, amt: q * b.p }; });
      const avgReal = sh ? cost / sh : avg;
      let remain = sh;
      out.sells = sells.map((s, k) => { const q = k === sells.length - 1 ? remain : Math.floor(sh * s.w); remain -= q; return { ...s, q, amt: q * s.p, pnl: q * (s.p * (1 - fee - tax) - avgReal) }; });
      out.shares = sh; out.cost = cost; out.left = left; out.avgReal = avgReal;
      out.lossAtStop = sh * (avgReal - stop * (1 - fee - tax));
      out.gainAll = out.sells.reduce((s, x) => s + x.pnl, 0);
    }
    return out;
  }

  /* 보유 중일 때 '팔 때' 신호(0~100, 높을수록 정리 쪽) */
  function sellScore(cs, I) {
    const i = cs.length - 1, c = cs[i].c, t = []; let s = 0;
    if (ok(I.rsi[i]) && I.rsi[i] > 75) { s += 20; t.push(`RSI ${I.rsi[i].toFixed(0)} 과열`); }
    if (ok(I.disp20[i]) && I.disp20[i] > 115) { s += 15; t.push(`이격도 ${I.disp20[i].toFixed(0)}`); }
    if (ok(I.pctB[i]) && I.pctB[i] > 1) { s += 10; t.push('볼린저 상단 위'); }
    if (ok(I.hist[i], I.hist[i - 1]) && I.hist[i] < I.hist[i - 1] && I.hist[i] > 0) { s += 10; t.push('MACD 상승 힘 줄어듦'); }
    if (ok(I.S[20][i]) && c < I.S[20][i]) { s += 20; t.push('종가가 20일선 아래'); }
    if (ok(I.S[60][i]) && c < I.S[60][i]) { s += 15; t.push('종가가 60일선 아래(중기 추세 꺾임)'); }
    if (ok(I.v20[i]) && cs[i].v > I.v20[i] * 2 && c < cs[i].o) { s += 10; t.push('큰 거래량 음봉'); }
    return { score: Math.min(100, s), why: t };
  }

  /* 조건검색(국내 개인 투자자·자동매매 개발자들이 많이 쓰는 형태) */
  const PRESETS = {
    gc: { name: '5·20일선 골든크로스', test: (cs, I, i) => ok(I.S[5][i], I.S[20][i], I.S[5][i - 1], I.S[20][i - 1]) && I.S[5][i] > I.S[20][i] && I.S[5][i - 1] <= I.S[20][i - 1] },
    vol: { name: '거래량 급증(2배)+양봉', test: (cs, I, i) => ok(I.v20[i]) && cs[i].v >= I.v20[i] * 2 && cs[i].c > cs[i].o },
    hi52: { name: '52주 신고가 근처(3% 안)', test: (cs, I, i) => ok(I.hi52[i]) && cs[i].c >= I.hi52[i] * 0.97 },
    align: { name: '정배열 20일선 눌림목', test: (cs, I, i) => ok(I.S[5][i], I.S[20][i], I.S[60][i], I.S[120][i]) && I.S[5][i] > I.S[20][i] && I.S[20][i] > I.S[60][i] && I.S[60][i] > I.S[120][i] && cs[i].l <= I.S[20][i] * 1.02 && cs[i].c >= I.S[20][i] },
    rsi: { name: 'RSI 30 아래→위 반등', test: (cs, I, i) => ok(I.rsi[i], I.rsi[i - 1]) && I.rsi[i - 1] < 30 && I.rsi[i] >= 30 },
    squeeze: { name: '볼린저 수축 뒤 상단 돌파', test: (cs, I, i) => { if (!ok(I.bbW[i], I.bbU[i])) return false; const w = I.bbW.slice(i - 60, i).filter((x) => x != null); if (w.length < 40) return false; const s = [...w].sort((a, b) => a - b); return I.bbW[i - 1] <= s[Math.floor(s.length * 0.2)] && cs[i].c > I.bbU[i]; } },
    vb: { name: '변동성 돌파(K=0.5) 마감', test: (cs, I, i) => cs[i].c > cs[i].o + 0.5 * (cs[i - 1].h - cs[i - 1].l) },
    disp: { name: '이격도 92 이하(과매도)', test: (cs, I, i) => ok(I.disp20[i]) && I.disp20[i] <= 92 },
    macd: { name: 'MACD 0선 아래 골든크로스', test: (cs, I, i) => ok(I.hist[i], I.hist[i - 1], I.macd[i]) && I.hist[i] > 0 && I.hist[i - 1] <= 0 && I.macd[i] < 0 },
  };
  function matches(cs, I) { const i = cs.length - 1; if (i < 60) return []; return Object.entries(PRESETS).filter(([, p]) => { try { return p.test(cs, I, i); } catch (e) { return false; } }).map(([k]) => k); }

  return { ind, techScore, grade, history, flowScore, plan, sellScore, PRESETS, matches, tick, rnd };
})();
