/* 📅 매일 전 종목 계산 결과(data/daily.json)를 화면에 붙이는 곳
 * data/daily.json: 평일 장 마감 뒤 GitHub Actions가 tools/build-daily.mjs로 코스피·코스닥 보통주 전부를 계산해 올림
 * 여기서 그리는 것: 스캐너 '전 종목' 모드 · 조건별 오늘 종목 수 · 시장 날씨·시장폭·업종 순위·조건 성적표 ·
 *   종목 RS·미너비니·CANSLIM · 관심 종목 새로 걸림/빠짐·한 조건 모자람 · 자료 기준일 배지(늦으면 경고)
 */
'use strict';

const DAILY = (() => {
  let mem = null;
  const MK = ['코스피', '코스닥'];
  const WX = { sun: '☀️', cloud: '⛅', gray: '☁️', rain: '🌧️' };

  /* ── 받기: 실패하면 마지막으로 받은 자료 ── */
  async function get() {
    if (mem && Date.now() - mem.at < (mem.d._stale ? 30e3 : 10 * 60e3)) return mem.d; // 못 받아서 옛 자료를 쓰는 중이면 30초 뒤 다시 받아 봄
    let d = null, stale = null;
    try {
      const r = await fetch('data/daily.json?t=' + Math.floor(Date.now() / 300e3), { cache: 'no-cache' });
      if (!r.ok) throw new Error('응답 ' + r.status);
      d = await r.json().catch(() => { throw new Error('자료를 끝까지 받지 못했어요'); }); prep(d); KV.set('daily', d); // 쓸 수 있는 자료만 저장
    } catch (e) { d = await KV.get('daily', null); if (!d) throw new Error('전 종목 계산 자료를 못 받았습니다(' + e.message + ')'); stale = e.message; }
    prep(d); d._stale = stale; mem = { at: Date.now(), d };
    return d;
  }
  function prep(d) {
    if (d._rows) return;
    d._rows = d.stocks.map((r) => { const o = {}; d.fields.forEach((f, i) => { o[f] = r[i]; }); return o; });
    d._by = new Map(d._rows.map((r) => [r.code, r]));
    d._pk = d.presets.map((p) => p[0]);
    d._pn = Object.fromEntries(d.presets);
    d._secRank = new Map(d.sectors.map((s) => [s.si, s]));
  }
  const bit = (b, j) => b != null && j >= 0 && !!(b & (1 << j));
  const isNew = (r, j) => bit(r.p, j) && r.y != null && !bit(r.y, j);
  const isOut = (r, j) => !bit(r.p, j) && bit(r.y, j);
  const nb = (b) => { let n = 0; while (b) { n += b & 1; b >>>= 1; } return n; };
  const dateK = (s) => { if (!s) return '-'; const t = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)); return `${+s.slice(4, 6)}/${+s.slice(6, 8)}(${'일월화수목금토'[new Date(t).getUTCDay()]})`; };
  // 증시 휴장일 — 날짜가 고정된 것만(설·추석·부처님오신날·선거일은 모름 → 화면 글에 '휴장일이면 정상'을 같이 적음). SUB = 주말과 겹치면 다음 월요일에 쉬는 날
  const OFF = '0101 0301 0501 0505 0606 0717 0815 1003 1009 1225 1231'.split(' '), SUB = '0301 0505 0815 1003 1009 1225'.split(' ');
  const md = (t) => new Date(t).toISOString().slice(5, 10).replace('-', '');
  const closed = (t) => { const w = new Date(t).getUTCDay(); return w % 6 === 0 || OFF.includes(md(t)) || (w === 1 && (SUB.includes(md(t - 86400e3)) || SUB.includes(md(t - 2 * 86400e3)))); };
  // 지금(한국 시간) 기준으로 자료가 있어야 할 거래일: 거래일 18시 뒤면 오늘, 아니면 그 전 거래일
  function expected() {
    const n = new Date(Date.now() + 9 * 3600e3);
    let t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
    if (n.getUTCHours() < 18) t -= 86400e3;
    while (closed(t)) t -= 86400e3;
    return new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
  }
  const isLate = (d) => d.asOf < expected();

  /* ── 기준일 배지(#10) ── */
  function badge(d) {
    const late = isLate(d);
    return `<div class="dbadge${late || d._stale || d.status !== 'CLOSE' ? ' late' : ''}">📅 전 종목 계산 <b>${dateK(d.asOf)} 정규장 마감</b> 기준 · ${kTime(Date.parse(d.builtAt))} 만듦 · ${d.stocks.length.toLocaleString('ko-KR')}종목${d.status !== 'CLOSE' ? ' · ⚠️ 장중에 만든 자료(마지막 봉 진행 중)' : ''}${late ? ` · ⚠️ ${dateK(expected())} 자료가 아직 없어요(휴장일이면 정상 · 보통 그날 밤~다음 날 새벽에 올라옴)` : ''}${d._stale ? ` · 인터넷이 안 돼 저장된 자료(${esc(d._stale)})` : ''}${checkLine(d)}</div>`;
  }
  // 자료 점검: 다른 출처와 종가 비교 결과 · 예비 출처(야후)로 채운 종목 수 · 공식 EPS(OpenDART) 사용 여부
  function checkLine(d) {
    const C = (d.checks || []).filter((c) => c.n), S = d.sources || {};
    if (!C.length && !S.fallback && !S.dart) return '';
    return `<br>🔎 자료 점검: ${C.map((c) => `${esc(c.src)} ${c.n.toLocaleString('ko-KR')}종목 중 ${c.eq == null ? `${c.match}% 일치(1% 안)` : `${c.eq.toLocaleString('ko-KR')}종목 똑같음`}`).join(' · ') || '비교 못 함'}${S.fallback ? ` · 네이버 대신 야후로 채운 일봉 ${S.fallback}개` : ''}${S.dart ? ` · 공식 EPS(OpenDART) ${S.dart}종목` : ''}`;
  }

  /* ── 조건별 오늘 종목 수(#3) ── */
  function counts(d, mkt) {
    const c = d.counts, out = {};
    d._pk.forEach((k) => { out[k] = mkt === 'KOSPI' ? c[0][k] : mkt === 'KOSDAQ' ? c[1][k] : (c[0][k] || 0) + (c[1][k] || 0); });
    return out;
  }
  // 지금(순위 상위) 스캐너의 조건 칩 옆에 숫자 붙이기
  async function fillChipCounts(host, mkt, live) {
    try {
      const d = await get(), n = counts(d, mkt); if (!live()) return; // 그사이 코스피↔코스닥을 바꿨으면 옛 숫자를 붙이지 않음
      host.querySelectorAll('[data-cond]').forEach((b) => { if (n[b.dataset.cond] != null && !b.querySelector('.ccnt')) b.insertAdjacentHTML('beforeend', `<span class="ccnt">${n[b.dataset.cond]}</span>`); });
      const note = host.querySelector('#sc_cntnote');
      if (note) note.innerHTML = `조건 옆 숫자 = ${dateK(d.asOf)} 장 마감 기준 ${mkt === 'KOSPI' ? '코스피' : '코스닥'} 전 종목 중 맞는 종목 수${isLate(d) ? ' <span style="color:#B26B00">(다음 자료가 아직 없음 · 휴장일이면 정상)</span>' : ''}`;
    } catch { /* 숫자 없이도 스캐너는 그대로 */ }
  }

  const rsCls = (rs) => (rs == null ? '' : rs >= 90 ? ' r90' : rs >= 70 ? ' r70' : rs < 30 ? ' r0' : '');
  const rsB = (rs, big) => `<span class="rsb${rsCls(rs)}${big ? ' big' : ''}" title="RS 등급: 같은 시장 안에서 최근 1년 강도 백분위(1~99)">RS ${rs == null ? '-' : rs}</span>`;
  const secName = (d, r) => (r.sec >= 0 ? d.secNames[r.sec] : '');

  /* ═════════ 스캐너 '전 종목' 모드(#1·#2·#3·#9) ═════════ */
  const DSORT = [['rs', 'RS 높은 순'], ['score', '진입 점수'], ['pct', '오늘 상승률'], ['val', '거래대금']];
  async function scan(host, S, save) {
    host.innerHTML = loading('전 종목 계산 자료를 받는 중…');
    let d; try { d = await get(); } catch (e) { host.innerHTML = errBox(e, true); return; }
    const n = counts(d, S.dm), chip = (on, attr, label) => `<button class="chip${on ? ' on' : ''}" type="button" ${attr}>${label}</button>`;
    host.innerHTML = `${badge(d)}<div class="card">
      <div class="chips">${[['ALL', '전체'], ['KOSPI', '코스피'], ['KOSDAQ', '코스닥']].map(([k, nm]) => chip(S.dm === k, `data-dm="${k}"`, nm)).join('')}</div>
      <div class="chips">${DSORT.map(([k, nm]) => chip(S.dsort === k, `data-ds="${k}"`, nm)).join('')}</div>
      <div class="chips">${chip(S.minVal, 'data-dtg="minVal"', '거래대금 30억 미만 빼기')}</div>
      <div class="muted" style="font-size:13px;margin:4px 0">조건 (숫자 = 오늘 맞는 종목 수 · 안 고르면 전부)</div>
      <div class="chips wrapchips">${d.presets.map(([k, nm]) => chip(S.dconds.includes(k), `data-dc="${k}"`, `${esc(nm)}<span class="ccnt">${n[k] || 0}</span>`)).join('')}</div>
      ${S.dconds.length > 1 ? `<div class="chips">${chip(S.mode === 'or', 'data-dmode="or"', '하나라도 맞으면')}${chip(S.mode === 'and', 'data-dmode="and"', '모두 맞아야')}</div>` : ''}
      <details class="muted" style="font-size:12px;margin-top:4px"><summary>새 조건 설명</summary><div style="line-height:1.6;margin-top:4px"><b>RS 등급</b>: 같은 시장 종목 중 최근 1년(1·3·6·9·12개월, 3개월에 가장 큰 비중) 지수보다 얼마나 더 올랐는지의 순위(99 = 상위 1%).<br><b>미너비니 추세 템플릿</b>: 이동평균 정배열·52주 위치·RS 70 이상 등 8가지를 모두 통과.<br><b>CANSLIM</b>: 실적(분기·연간 EPS)·신고가·거래량·RS·외국인/기관·시장 날씨 7가지 중 5개 이상(RS 70↑·50일선 위 종목만 실적을 확인).</div></details></div>
      <div id="sd_out"></div>`;
    const re = () => scan(host, S, save);
    host.querySelectorAll('[data-dm]').forEach((b) => (b.onclick = () => { S.dm = b.dataset.dm; S.dn = 60; save(re); }));
    host.querySelectorAll('[data-ds]').forEach((b) => (b.onclick = () => { S.dsort = b.dataset.ds; S.dn = 60; save(re); }));
    host.querySelectorAll('[data-dtg]').forEach((b) => (b.onclick = () => { S[b.dataset.dtg] = !S[b.dataset.dtg]; save(re); }));
    host.querySelectorAll('[data-dmode]').forEach((b) => (b.onclick = () => { S.mode = b.dataset.dmode; save(re); }));
    host.querySelectorAll('[data-dc]').forEach((b) => (b.onclick = () => { const k = b.dataset.dc; S.dconds = S.dconds.includes(k) ? S.dconds.filter((x) => x !== k) : [...S.dconds, k]; S.dn = 60; save(re); }));
    drawList(d, S, host.querySelector('#sd_out'), save, re);
  }
  function drawList(d, S, out, save, re) {
    const js = S.dconds.map((k) => d._pk.indexOf(k)).filter((j) => j >= 0);
    const inMk = (r) => S.dm === 'ALL' || d.markets[r.m] === S.dm;
    const hit = (r) => !js.length || (S.mode === 'and' ? js.every((j) => bit(r.p, j)) : js.some((j) => bit(r.p, j)));
    let rows = d._rows.filter((r) => inMk(r) && (!S.minVal || (r.val != null && r.val >= 30)) && hit(r));
    const key = { rs: (r) => r.rs ?? -1, score: (r) => r.score ?? -1, pct: (r) => r.pct ?? -99, val: (r) => r.val ?? -1 }[S.dsort] || ((r) => r.rs ?? -1);
    rows.sort((a, b) => key(b) - key(a));
    const fresh = js.length ? rows.filter((r) => js.some((j) => isNew(r, j))) : [];
    const gone = js.length ? d._rows.filter((r) => inMk(r) && js.some((j) => isOut(r, j)) && !hit(r)) : [];
    const shown = rows.slice(0, S.dn);
    out.innerHTML = `${SCORE_HELP}<div class="muted" style="font-size:12px;margin:0 2px 6px">${rows.length.toLocaleString('ko-KR')}종목${js.length ? ` · 🆕 오늘 새로 걸림 <b>${fresh.length}</b> · 빠짐 <b>${gone.length}</b>` : ''} · ${DSORT.find((x) => x[0] === S.dsort)[1]}</div>
      ${shown.map((r) => rowHtml(d, r, js)).join('') || '<div class="empty">조건에 맞는 종목이 없습니다. 조건을 줄여 보세요.</div>'}
      ${rows.length > shown.length ? `<button class="btn block" id="sd_more" type="button">더 보기 (${rows.length - shown.length}개 남음)</button>` : ''}
      ${gone.length ? `<details class="card" style="margin-top:8px"><summary><b>어제는 맞았는데 오늘 빠진 종목 ${gone.length}개</b></summary>${gone.slice(0, 60).map((r) => `<a class="row spread srow" href="#/c/${r.code}"><span>${esc(r.name)} <span class="muted" style="font-size:12px">${r.code} · ${esc(secName(d, r))}</span></span><span>${rsB(r.rs)} <span class="${updn(r.pct)}">${pct(r.pct, 1)}</span></span></a>`).join('')}</details>` : ''}`;
    const more = out.querySelector('#sd_more'); if (more) more.onclick = () => { S.dn += 60; save(() => drawList(d, S, out, save, re)); };
  }
  function rowHtml(d, r, js) {
    const mmN = nb(r.mm || 0), tags = [];
    d._pk.forEach((k, j) => { if (bit(r.p, j) && (!js.length || js.includes(j) || tags.length < 3)) tags.push(`<span class="cbadge${js.includes(j) ? ' hit' : ''}">${isNew(r, j) ? '🆕 ' : ''}${esc(d._pn[k])}</span>`); });
    return `<a class="item scrowk" href="#/c/${r.code}"><div class="row spread"><div class="row" style="gap:10px;min-width:0">${scoreCell(r.score)}<div style="min-width:0"><div class="t ellip">${esc(r.name)} <span class="muted" style="font-size:12px">${r.code}</span></div>
      <div class="muted" style="font-size:12px">${rsB(r.rs)} 미너비니 ${mmN}/8${r.cs != null ? ` · CANSLIM ${nb(r.cs)}/7` : ''}${secName(d, r) ? ' · ' + esc(secName(d, r)) : ''}${r.val != null ? ` · ${r.val.toLocaleString('ko-KR')}억` : ''}</div></div></div>
      <div style="text-align:right;flex:none"><b>${won(r.c)}</b><div class="${updn(r.pct)}" style="font-size:13px;font-weight:700">${pct(r.pct, 1)}</div></div></div>
      ${tags.length ? `<div class="chips" style="margin:6px 0 0;padding:0;flex-wrap:wrap">${tags.join('')}</div>` : ''}</a>`;
  }

  /* ═════════ 시장·뉴스: 시장 날씨(#5)·시장폭(#6)·업종 순위(#7)·조건 성적표(#8) ═════════ */
  async function market(host) {
    let d; try { d = await get(); } catch (e) { host.innerHTML = errBox(e, true); return; }
    host.innerHTML = badge(d) + weatherHtml(d) + breadthHtml(d) + sectorHtml(d) + scoreboardHtml(d);
    host.querySelectorAll('[data-sec]').forEach((b) => (b.onclick = () => {
      const box = host.querySelector(`#secm_${b.dataset.sec}`); if (!box) return;
      if (box.innerHTML) { box.innerHTML = ''; return; }
      const mem = d._rows.filter((r) => r.sec === +b.dataset.sec && r.rs != null).sort((a, c) => c.rs - a.rs).slice(0, 15);
      box.innerHTML = `<div class="secmem">${mem.map((r) => `<a class="row spread srow" href="#/c/${r.code}"><span>${esc(r.name)} <span class="muted" style="font-size:12px">미너비니 ${nb(r.mm || 0)}/8</span></span><span>${rsB(r.rs)} <span class="${updn(r.pct)}">${pct(r.pct, 1)}</span></span></a>`).join('')}</div>`;
    }));
  }
  function weatherHtml(d) {
    const one = (w, m) => (!w ? `<div class="muted">${MK[m]} 자료 없음</div>` : `<div class="wx wx-${w.cls}"><div class="wxhead"><div class="wxscore">${w.score}</div><div><div style="font-size:17px;font-weight:800">${MK[m]} ${WX[w.cls] || ''} ${esc(w.name)}</div><div class="muted" style="font-size:13px">규칙상 주식 비중 ${esc(w.expo)} (참고)</div></div></div>
      ${w.items.map((x) => `<div class="mkrow"><span class="lvtag ${x.good ? 'lv-good' : x.pts > 0 ? 'lv-warn' : 'lv-bad'}">${x.pts}/${x.max}</span><div class="mkbody"><b>${esc(x.name)}</b> <span class="muted" style="font-size:13px">${esc(x.text)}</span></div></div>`).join('')}</div>`);
    return `<div class="card"><h2>🌤️ 시장 날씨 점수 <span class="muted" style="font-size:12px;font-weight:400">지금 주식을 늘려도 되는 장인지 규칙으로 센 점수</span></h2>
      ${d.weather.map(one).join('<div style="height:10px"></div>')}
      <details style="margin-top:8px"><summary class="muted">점수 읽는 법</summary><div class="muted" style="font-size:13px;line-height:1.6">80점↑ 맑음 · 60↑ 구름 조금 · 40↑ 흐림 · 그 아래 비. 지수 추세 45점 + 분산일 20점 + 상승 확인일 15점 + 시장폭 20점.<br><b>분산일</b>: 지수가 0.2% 넘게 내리면서 거래량이 전날보다 많은 날 — 큰손이 파는 흔적. 25일 안에 5일 넘게 쌓이면 조심.<br><b>상승 확인일</b>: 최근 60일 바닥 뒤 4번째 날부터, 지수가 1.25% 넘게 오르고 거래량이 늘어난 날 — 반등이 진짜일 가능성을 확인하는 신호.<br>규칙 계산이며 앞날을 보장하지 않습니다.</div></details></div>`;
  }
  function breadthHtml(d) {
    const cls = (x, g, b) => (x == null ? '' : x >= g ? 'good' : x <= b ? 'bad' : '');
    const today = (b, m) => { const x = b[b.length - 1]; if (!x) return ''; return `<div class="mkrow"><span class="lvtag ${x.a50 >= 60 ? 'lv-good' : x.a50 <= 30 ? 'lv-bad' : 'lv-warn'}">${MK[m]}</span><div class="mkbody" style="font-size:13px">4% 넘게 오름 <b class="up">${x.up4}</b> · 내림 <b class="dn">${x.dn4}</b> · 오름/내림 ${x.adv}/${x.dec}<br>50일선 위 <b>${x.a50}%</b> · 200일선 위 <b>${x.a200}%</b> · T2108(40일선 위) <b>${x.t2108}%</b> · 52주 신고가 ${x.hi} / 신저가 ${x.lo}</div></div>`; };
    const table = (b, m) => `<div class="muted" style="font-size:12px;margin-top:8px">${MK[m]} 최근 ${b.length}거래일</div><div class="tblwrap"><table class="itbl num brtbl"><tr><th>날짜</th><th>4%↑</th><th>4%↓</th><th>오름/내림</th><th>50일선↑</th><th>T2108</th><th>신고/신저</th></tr>
      ${[...b].reverse().map((x) => `<tr><td>${dateK(x.d)}</td><td class="${x.up4 > x.dn4 * 1.5 ? 'bg-up' : ''}">${x.up4}</td><td class="${x.dn4 > x.up4 * 1.5 ? 'bg-dn' : ''}">${x.dn4}</td><td>${x.adv}/${x.dec}</td><td class="${cls(x.a50, 60, 30)}">${x.a50}%</td><td class="${cls(x.t2108, 70, 20)}">${x.t2108}%</td><td>${x.hi}/${x.lo}</td></tr>`).join('')}</table></div>`;
    return `<div class="card"><h2>📊 시장폭 <span class="muted" style="font-size:12px;font-weight:400">지수 말고 종목 전체가 어떤지</span></h2>
      ${d.breadth.map(today).join('')}
      <details style="margin-top:6px"><summary><b>최근 20일 표</b> <span class="muted" style="font-size:12px">색: 오른 종목이 많은 날 빨강·내린 종목이 많은 날 파랑</span></summary>${d.breadth.map(table).join('')}
        <div class="muted" style="font-size:12px;line-height:1.6">지수는 큰 종목 몇 개만 올라도 오릅니다. 50일선 위 종목이 30% 아래면 대부분 종목이 약한 장, 60% 위면 넓게 강한 장. T2108이 20% 아래면 지나치게 팔린 구간(반등이 자주 나왔던 곳), 70% 위면 지나치게 오른 구간입니다.</div></details></div>`;
  }
  function sectorHtml(d) {
    const total = d.sectors.length;
    const row = (s) => { const mv = s.rank5 == null ? 0 : s.rank5 - s.rank;
      return `<div class="secrow"><span class="rk">${s.rank}위${mv ? ` <span class="mv ${mv > 0 ? 'up' : 'dn'}">${mv > 0 ? '▲' : '▼'}${Math.abs(mv)}</span>` : ''}</span><div class="nm"><button class="linkbtn" type="button" data-sec="${s.si}"><b>${esc(s.name)}</b></button> <span class="muted" style="font-size:12px">${s.n}종목 · 평균 RS ${s.rs}</span>
        <div style="font-size:12px">${s.lead.map((c) => { const r = d._by.get(c); return r ? `<a class="leadlink" href="#/c/${c}">${esc(r.name)} <b>${r.rs}</b></a>` : ''; }).join('')}</div><div id="secm_${s.si}"></div></div>
        <div style="text-align:right;flex:none;font-size:12px"><div class="${updn(s.d1)}">오늘 ${pct(s.d1, 1)}</div><div class="${updn(s.m1)}">1달 ${pct(s.m1, 1)}</div></div></div>`; };
    return `<div class="card"><h2>🏭 업종 순위 <span class="muted" style="font-size:12px;font-weight:400">구성 종목 RS 평균 · ▲▼ = 5거래일 전보다</span></h2>
      ${d.sectors.slice(0, 10).map(row).join('')}
      <details style="margin-top:6px"><summary><b>나머지 ${Math.max(0, total - 10)}개 업종</b></summary>${d.sectors.slice(10).map(row).join('')}</details>
      <div class="muted" style="font-size:12px;margin-top:6px">업종 이름을 누르면 그 업종에서 RS가 높은 종목 15개 · 이름 옆 숫자 = 대표 종목 RS · 업종 분류: 네이버 증권</div></div>`;
  }
  function scoreboardHtml(d) {
    const cell = (h) => (!h || !h.n ? '<td class="muted">-</td>' : `<td class="sbcell"><b class="${updn(h.med)}">${pct(h.med, 1)}</b><br><span class="muted" style="font-size:11px">승률 ${h.win}% · 지수 대비 ${pct(h.ex, 1)}${h.n < 30 ? ' · 표본 적음' : ''}</span></td>`);
    return `<div class="card"><h2>📈 조건 성적표 <span class="muted" style="font-size:12px;font-weight:400">조건에 새로 걸린 뒤 실제로 어땠나</span></h2>
      <div class="tblwrap"><table class="itbl num"><tr><th>조건</th>${d.hz.map((x) => `<th>${x}일 뒤</th>`).join('')}<th>신호 수</th></tr>
      ${d.scoreboard.map((s) => `<tr><td style="white-space:normal;text-align:left">${esc(d._pn[s.k] || s.k)}</td>${s.h.map(cell).join('')}<td>${(s.h[0].n || 0).toLocaleString('ko-KR')}</td></tr>`).join('')}</table></div>
      <div class="muted" style="font-size:12px;line-height:1.6">${dateK(d.sbFrom)}~${dateK(d.asOf)} 동안 조건에 <b>새로</b> 걸린 날 종가에 샀다고 치고 5·20·60거래일 뒤 종가까지 수익률의 <b>중앙값</b>(가운데 값)과 승률(오른 비율). '지수 대비'는 같은 기간 코스피·코스닥보다 얼마나 더(+)·덜(−) 올랐는지. 수수료·세금 빼지 않음. 매일 같은 규칙으로 다시 계산하며, 그날 알 수 없던 미래 값은 쓰지 않습니다. 과거 결과일 뿐 앞날을 보장하지 않습니다.</div></div>`;
  }

  /* ═════════ 종목 분석: RS·미너비니·CANSLIM·오늘 조건(#2·#4·#9) ═════════ */
  async function stock(host, code) {
    let d; try { d = await get(); } catch { host.innerHTML = ''; return; }
    const r = d._by.get(code);
    if (!r) { host.innerHTML = `<div class="card muted" style="font-size:13px">🏆 주도주 체크: 매일 계산 목록에 없는 종목입니다(ETF·우선주·스팩·리츠·신규 상장·거래정지 등).</div>`; return; }
    const mm = d.mm.map((t, k) => [t, bit(r.mm, k)]), mmN = mm.filter((x) => x[1]).length, miss = mm.filter((x) => !x[1]);
    const S = r.sec >= 0 ? d._secRank.get(r.sec) : null;
    const today = d._pk.map((k, j) => (bit(r.p, j) ? `<span class="cbadge hit">${isNew(r, j) ? '🆕 ' : '✔ '}${esc(d._pn[k])}</span>` : isOut(r, j) ? `<span class="cbadge">빠짐: ${esc(d._pn[k])}</span>` : '')).join('');
    const csRow = (k) => { const known = bit(r.csk, k), ok2 = bit(r.cs, k); return `<div class="${known ? (ok2 ? '' : 'no') : 'no'}">${known ? (ok2 ? '✅' : '❌') : '➖'} <b>${d.csNames[k][0]}</b> ${esc(d.csNames[k][1])}</div>`; };
    const eps = (v) => (v == null ? '-' : v === 'T' ? '흑자 전환' : pct(v, 0));
    host.innerHTML = `<div class="card"><h2>🏆 주도주 체크 <span class="muted" style="font-size:12px;font-weight:400">${dateK(d.asOf)} 장 마감 기준 · 매일 계산</span></h2>
      <div class="row" style="gap:12px;align-items:center">${rsB(r.rs, true)}<div style="font-size:14px">${r.rs == null ? '상장한 지 얼마 안 돼(약 3달 미만) RS를 계산하지 않았어요' : `같은 시장(${MK[r.m]}) 종목 중 최근 1년 강도 <b>상위 ${Math.max(1, 100 - r.rs)}%</b>`}${r.rs5 != null && r.rs != null ? `<div class="muted" style="font-size:12px">5거래일 전 RS ${r.rs5} → ${r.rs >= r.rs5 ? '<span class="up">강해짐</span>' : '<span class="dn">약해짐</span>'}</div>` : ''}${S ? `<div class="muted" style="font-size:12px">업종 ${esc(S.name)} · 업종 순위 ${S.rank}/${d.sectors.length}위</div>` : ''}</div></div>
      ${today ? `<div class="chips" style="flex-wrap:wrap;margin-top:8px">${today}</div>` : ''}
      <h4>📐 미너비니 추세 템플릿 <b>${mmN}/8</b>${mmN === 8 ? ' <span class="cbadge hit">모두 통과</span>' : mmN === 7 ? ` <span class="cbadge warn">한 조건만 모자람: ${esc(miss[0][0])}</span>` : ''}</h4>
      <div class="mmgrid">${mm.map(([t, v]) => `<div class="${v ? '' : 'no'}">${v ? '✅' : '❌'} ${esc(t)}</div>`).join('')}</div>
      <h4>🧾 CANSLIM ${r.csk != null ? `<b>${nb(r.cs)}/7</b>` : ''}</h4>
      ${r.csk == null ? '<div class="muted" style="font-size:13px">RS 70 이상·50일선 위 종목만 실적·수급까지 확인합니다. 지금은 그 조건이 아니라 계산하지 않았어요.</div>'
        : `<div class="mmgrid">${d.csNames.map((_, k) => csRow(k)).join('')}</div><div class="muted" style="font-size:12px">EPS 증가율: 최근 분기 ${eps(r.epsQ)} (1년 전 같은 분기 대비) · 최근 연간 ${eps(r.epsA)} · ➖ = 자료 없음 · 재무: ${r.esrc === 'D' ? 'OpenDART 공식 재무제표' : '네이버 증권'}</div>`}
      <details style="margin-top:6px"><summary class="muted">읽는 법</summary><div class="muted" style="font-size:13px;line-height:1.6"><b>RS 등급</b>은 1·3·6·9·12개월 수익률에서 같은 기간 지수 수익률을 뺀 값을 섞어(3개월 30%) 같은 시장 안에서 순위를 매긴 것. 80↑이면 시장을 이끄는 종목 쪽.<br><b>미너비니 추세 템플릿</b>은 마크 미너비니가 쓰는 '2단계 상승 추세' 확인표. <b>CANSLIM</b>은 윌리엄 오닐의 성장주 고르는 7가지 기준. 모두 공부용 규칙 계산입니다.</div></details></div>`;
  }

  /* ═════════ 관심: 새로 걸림/빠짐·한 조건 모자람(#9) ═════════ */
  async function watch(host) {
    let d; try { d = await get(); } catch { return; }
    host.querySelectorAll('[data-dl]').forEach((el) => {
      const r = d._by.get(el.dataset.dl); if (!r) return;
      const mmN = nb(r.mm || 0), miss = d.mm.filter((_, k) => !bit(r.mm, k));
      const nw = d._pk.map((k, j) => (isNew(r, j) ? `<span class="cbadge hit">🆕 ${esc(d._pn[k])}</span>` : '')).join(''), out = d._pk.map((k, j) => (isOut(r, j) ? `<span class="cbadge">빠짐: ${esc(d._pn[k])}</span>` : '')).join('');
      el.innerHTML = `${rsB(r.rs)} · 미너비니 ${mmN}/8${mmN === 7 ? ` — <b style="color:#B26B00">한 조건만 모자람: ${esc(miss[0])}</b>` : ''}${r.cs != null ? ` · CANSLIM ${nb(r.cs)}/7${nb(r.cs) === 4 ? ' <b style="color:#B26B00">(하나만 더 맞으면 5)</b>' : ''}` : ''} <span class="muted">(${dateK(d.asOf)} 마감)</span>${nw || out ? `<div class="chips" style="margin:4px 0 0;padding:0;flex-wrap:wrap">${nw}${out}</div>` : ''}`;
    });
  }

  return { get, badge, counts, fillChipCounts, scan, market, stock, watch, dateK, isLate };
})();
