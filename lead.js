/* 한국 주식 스캐너 — 주도주·시장 날씨 계산 (매일 전 종목 계산 tools/build-daily.mjs 와 앱이 같이 씀)
 * RS 등급(1~99) · 미너비니 추세 템플릿(8가지) · CANSLIM 7가지 · 시장 날씨 점수(분산일·상승 확인일·시장폭)
 * 계산만(화면·네트워크·주문 없음). 정해 둔 규칙으로 센 값이며 매매 권유가 아니다(공부용).
 * 봉: 오래된 것부터 [{t, o, h, l, c, v}]
 */
'use strict';

const LEAD = (() => {
  const ok = (...xs) => xs.every((x) => x != null && Number.isFinite(x));
  const sma = (a, n) => { const o = a.map(() => null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
  const ema = (a, n) => { const o = a.map(() => null), k = 2 / (n + 1); let e = null; for (let i = 0; i < a.length; i++) { if (i === n - 1) { let s = 0; for (let j = 0; j < n; j++) s += a[j]; e = s / n; o[i] = e; } else if (i >= n) { e = a[i] * k + e * (1 - k); o[i] = e; } } return o; };
  // 최근 n봉 최고·최저(이번 봉 포함) — 봉이 min개보다 적으면 null
  function roll(a, n, min, isMax) {
    const o = a.map(() => null), q = [];
    for (let i = 0; i < a.length; i++) {
      while (q.length && (isMax ? a[q[q.length - 1]] <= a[i] : a[q[q.length - 1]] >= a[i])) q.pop();
      q.push(i); if (q[0] <= i - n) q.shift();
      if (i >= min - 1) o[i] = a[q[0]];
    }
    return o;
  }
  const rollMax = (a, n, min = 60) => roll(a, n, min, true);
  const rollMin = (a, n, min = 60) => roll(a, n, min, false);
  const med = (xs) => { const s = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const bits = (arr) => arr.reduce((s, v, k) => s | (v ? 1 << k : 0), 0);
  const nbits = (b) => { let n = 0; while (b) { n += b & 1; b >>>= 1; } return n; };
  const has = (b, k) => !!(b & (1 << k));

  /* ── RS 등급: 1·3·6·9·12개월 수익률에서 같은 기간 지수 수익률을 뺀 값을 20·30·20·15·15%로 섞은 원점수 → 같은 시장 안 백분위(1~99) ── */
  const RS_WIN = [[21, 0.2], [63, 0.3], [126, 0.2], [189, 0.15], [252, 0.15]];
  // c: 종목 종가, ic: 같은 날 지수 종가(없는 날은 null). 63봉이 안 되면 null
  function rsRaw(c, ic, i) {
    let s = 0, w = 0;
    for (const [n, wt] of RS_WIN) {
      const j = i - n; if (j < 0) continue;
      if (!ok(c[i], c[j], ic[i], ic[j]) || c[j] <= 0 || ic[j] <= 0) continue;
      s += wt * (c[i] / c[j] - ic[i] / ic[j]); w += wt;
    }
    return w >= 0.5 ? (s / w) * 100 : null;
  }
  // 원점수 배열(null 허용) → 1~99 백분위
  function ratings(raws) {
    const idx = raws.map((v, k) => [v, k]).filter((x) => x[0] != null).sort((a, b) => a[0] - b[0]);
    const out = raws.map(() => null), n = idx.length;
    idx.forEach(([, k], r) => { out[k] = n > 1 ? Math.round(1 + (r / (n - 1)) * 98) : 50; });
    return out;
  }

  /* ── 미너비니 추세 템플릿 8가지 ── */
  const MM = ['종가가 150·200일선 위', '150일선이 200일선 위', '200일선이 1달째 오름', '50일선이 150·200일선 위', '종가가 50일선 위', '52주 저점보다 30% 이상 위', '52주 고점에서 25% 안', 'RS 70 이상'];
  // M: {50, 150, 200} 이동평균 배열, hi·lo: 52주(250봉) 최고·최저
  function mmChecks(c, M, i, hi, lo, rs) {
    const x = c[i], a = M[50][i], b = M[150][i], d = M[200][i], d21 = i >= 21 ? M[200][i - 21] : null;
    return [ok(x, b, d) && x > b && x > d, ok(b, d) && b > d, ok(d, d21) && d > d21, ok(a, b, d) && a > b && a > d, ok(x, a) && x > a, ok(x, lo) && x >= lo * 1.3, ok(x, hi) && x >= hi * 0.75, rs != null && rs >= 70];
  }

  /* ── CANSLIM 7가지 (C·A는 네이버 재무의 EPS, I는 외국인+기관 순매수, M은 시장 날씨 점수) ── */
  const CS = [['C', '최근 분기 EPS가 1년 전 같은 분기보다 25% 이상'], ['A', '최근 연간 EPS가 전년보다 25% 이상'], ['N', '52주 고점에서 15% 안(신고가 근처)'], ['S', '최근 10일 안에 큰 거래량 양봉(50일 평균 1.5배)'], ['L', 'RS 80 이상(주도주)'], ['I', '외국인+기관 20일 순매수'], ['M', '시장 날씨 60점 이상']];
  // 네이버 financeInfo → EPS 성장률(%) — 최근 실적(전망치 제외)과 비교 대상(분기: 1년 전 같은 분기, 연간: 전년). 둘 다 흑자여야 계산
  function epsGrowth(fin, quarter) {
    const fi = fin && (fin.financeInfo || fin); if (!fi || !fi.trTitleList || !fi.rowList) return null;
    const row = fi.rowList.find((r) => r.title === 'EPS'); if (!row) return null;
    const keys = fi.trTitleList.filter((t) => t.isConsensus !== 'Y').map((t) => t.key).sort(); if (keys.length < 2) return null;
    const last = keys[keys.length - 1], prev = quarter ? String(+last - 100) : keys[keys.length - 2];
    const v = (k) => { const c = row.columns && row.columns[k]; const n = c ? Number(String(c.value).replace(/,/g, '')) : NaN; return Number.isFinite(n) ? n : null; };
    const a = v(last), b = v(prev);
    if (a == null || b == null) return null;
    return { last, prev, eps: a, prevEps: b, growth: b > 0 && a > 0 ? (a / b - 1) * 100 : null, turn: b <= 0 && a > 0 };
  }
  // 항목별 true/false/null(자료 없음) → bits(통과)·known(자료 있음)
  function canslim(x) {
    const r = [x.gq == null ? null : x.gq >= 25, x.ga == null ? null : x.ga >= 25, ok(x.c, x.hi) ? x.c >= x.hi * 0.85 : null, x.bigVol == null ? null : !!x.bigVol, x.rs == null ? null : x.rs >= 80, x.flow20 == null ? null : x.flow20 > 0, x.weather == null ? null : x.weather >= 60];
    return { pass: bits(r.map((v) => v === true)), known: bits(r.map((v) => v != null)), n: r.filter((v) => v === true).length };
  }
  // 최근 10봉 안에 50일 평균 거래량의 1.5배 넘는 양봉이 있었나
  function bigVolUp(cs, v50, i) { for (let k = Math.max(1, i - 9); k <= i; k++) if (ok(v50[k - 1]) && cs[k].c > cs[k].o && cs[k].c > cs[k - 1].c && cs[k].v >= v50[k - 1] * 1.5) return true; return false; }

  /* ── 시장 날씨 점수(0~100): 지수 추세·분산일·상승 확인일·시장폭 ── */
  const LEVELS = [[80, 'sun', '맑음', '80~100%'], [60, 'cloud', '구름 조금', '50~80%'], [40, 'gray', '흐림', '20~50%'], [0, 'rain', '비', '0~20%']];
  function level(score) { return LEVELS.find((l) => score >= l[0]); }
  // ics: 지수 일봉, br: {above50 (%), hi, lo} 오늘 시장폭(없으면 그 항목 0점)
  function weather(ics, br) {
    const c = ics.map((k) => k.c), v = ics.map((k) => k.v), n = c.length, i = n - 1;
    if (n < 60) return null;
    const m50 = sma(c, 50), m200 = sma(c, 200), e21 = ema(c, 21), items = [];
    const add = (name, pts, max, text) => items.push({ name, pts, max, good: pts >= max * 0.99, text });
    add('지수가 50일선 위', ok(m50[i]) && c[i] > m50[i] ? 20 : 0, 20, ok(m50[i]) ? `50일선 대비 ${((c[i] / m50[i] - 1) * 100).toFixed(1)}%` : '자료 부족');
    add('50일선이 200일선 위', ok(m50[i], m200[i]) && m50[i] > m200[i] ? 15 : 0, 15, ok(m200[i]) ? (m50[i] > m200[i] ? '중기 상승 흐름' : '중기 하락 흐름') : '자료 부족');
    add('지수가 21일 지수이동평균 위', ok(e21[i]) && c[i] > e21[i] ? 10 : 0, 10, ok(e21[i]) ? `21일 EMA 대비 ${((c[i] / e21[i] - 1) * 100).toFixed(1)}%` : '자료 부족');
    // 분산일: 최근 25봉 중 −0.2% 이상 내리면서 거래량이 전날보다 많은 날(큰손 매도 흔적)
    const dd = []; for (let k = Math.max(1, n - 25); k < n; k++) if (c[k] / c[k - 1] - 1 <= -0.002 && v[k] > v[k - 1]) dd.push(ics[k].t);
    add('분산일(최근 25일)', dd.length <= 2 ? 20 : dd.length <= 4 ? 10 : 0, 20, `${dd.length}일${dd.length >= 5 ? ' — 매도 압력 큼' : dd.length >= 3 ? ' — 늘어나는 중' : ''}`);
    // 상승 확인일: 최근 60봉 최저 종가 뒤 4번째 날부터, +1.25% 이상 오르며 거래량이 전날보다 많은 날
    let lowK = Math.max(0, n - 60); for (let k = lowK; k < n; k++) if (c[k] <= c[lowK]) lowK = k;
    let ftd = null; for (let k = lowK + 3; k < n; k++) if (k > 0 && c[k] / c[k - 1] - 1 >= 0.0125 && v[k] > v[k - 1]) { ftd = k; break; }
    const rally = i - lowK; // 저점 뒤 지난 거래일 수
    add('상승 확인일', ftd != null ? 15 : 0, 15, ftd != null ? `저점(${rally}일 전) 뒤 ${ftd - lowK}일째에 확인` : lowK === i ? '오늘이 최근 60일 최저' : `저점 뒤 ${rally}일째 — 확인일 아직`);
    const a50 = br && br.above50 != null ? br.above50 : null;
    add('50일선 위 종목 비율', a50 == null ? 0 : a50 >= 60 ? 10 : a50 >= 40 ? 5 : 0, 10, a50 == null ? '자료 없음' : `${a50.toFixed(0)}%`);
    const hl = br && br.hi != null ? br : null;
    add('52주 신고가 > 신저가 종목', hl && hl.hi > hl.lo ? 10 : 0, 10, hl ? `신고가 ${hl.hi} · 신저가 ${hl.lo}` : '자료 없음');
    const score = items.reduce((s, x) => s + x.pts, 0), L = level(score);
    return { score, cls: L[1], name: L[2], expo: L[3], items, dd: dd.length, ddDays: dd, ftd: ftd != null ? ics[ftd].t : null, lowT: ics[lowK].t, rally };
  }

  return { ok, sma, ema, rollMax, rollMin, med, bits, nbits, has, RS_WIN, rsRaw, ratings, MM, mmChecks, CS, epsGrowth, canslim, bigVolUp, LEVELS, level, weather };
})();
