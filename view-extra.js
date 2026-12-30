/* 종목 분석 보조 카드 + 🔔 알림 + 업종 흐름 기록 (공부용, 자동 주문 없음)
 * ① 호가 5단계·매수/매도 잔량·체결 힘(1분봉으로 근사)·장전/시간외(NXT) 가격
 * ② 경고 배지(투자주의·경고·위험, 공매도 과열, 단기과열, 관리종목, 거래정지 — 거래소 시장조치 공시 기준)
 * ③ 일정·이벤트(실적 예고·배당/기준일·주총·IR·증자) + 공시 목록(눌러서 원문)
 * ④ 디스코드 알림(가격 도달·점수·조건·새 공시) — 내 구글 스크립트가 10분마다 확인
 * ⑤ 업종 흐름 기록(며칠째 강한/약한 업종)
 */
'use strict';

/* ───────── 알림 저장·동기화 ───────── */
async function getRules() { return await KV.get('alertRules', []); }
async function relayPost(action, extra) {
  const url = await relayUrl(), key = await KV.get('alertKey', '');
  if (!key) throw new Error('🧮 도구 → 🔔 디스코드 알림에서 앱 키를 먼저 넣어 주세요');
  let r; try { r = await fetch(url, { method: 'POST', body: JSON.stringify({ key, action, ...(extra || {}) }) }); } catch { throw new Error('중계에 연결하지 못했습니다'); }
  let d; try { d = JSON.parse(await r.text()); } catch { throw new Error('중계 응답을 읽지 못했습니다'); }
  if (!d.ok) throw new Error(d.error === 'denied' ? '앱 키가 다릅니다(편집기 실행 로그의 앱 키 확인)' : d.error || '오류');
  return d;
}
// 알림 규칙과 관심 종목(새 공시 확인용)을 스크립트로 보냄. 키가 없으면 폰에만 저장
async function syncAlerts(silent, strict) { // strict: 실패 이유를 부른 쪽에서 보여 줌
  if (!(await KV.get('alertKey', ''))) { if (!silent) toast('폰에만 저장했습니다 — 디스코드로 받으려면 도구에서 알림 연결'); return null; }
  try { const d = await relayPost('setAlerts', { rules: await getRules(), watch: await getWatch(), opts: await KV.get('alertOpts', { disc: true, warnOnly: false }) }); if (!silent) toast('알림 설정을 보냈습니다'); return d; }
  catch (e) { if (strict) throw e; if (!silent) toast('⚠️ ' + e.message); return null; }
}
// 공시 제목 앞의 회사 이름 떼기: '(주)앤로보틱스 …', '코스모로보틱스 주식회사 …', '삼성전자(주) …'
const stripCo = (t) => String(t || '').replace(/^(\(주\)\s*)?\S+?(\(주\)|\s+주식회사|\s+\(주\))?\s+/, '');
const RULE_TXT = (r) => (r.type === 'above' ? `${won(r.v)}원 이상` : r.type === 'below' ? `${won(r.v)}원 이하` : r.type === 'score' ? `진입 점수 ${r.v}점 이상(장 마감 뒤)` : `조건 일치(장 마감 뒤)${r.conds && r.conds.length ? ': ' + r.conds.map((c) => KS.PRESETS[c] ? KS.PRESETS[c].name : c).join(', ') : ': 아무 조건'}`);

/* ───────── 종목 화면 보조 카드 ───────── */
async function stockExtras(code, name, P, price, live) {
  // 알림 카드(바로)
  drawAlertCard(code, name, P, price, live);
  // 호가·체결 힘·장전/시간외
  Promise.all([api('orderbook', { code }, 15e3), api('minute', { code, n: 1, days: 1 }, 60e3).catch(() => null)]).then(([ob, mn]) => {
    if (live() && $('#s_ob')) $('#s_ob').innerHTML = orderbookHtml(ob, mn ? toCs(mn.cs) : []);
  }).catch((e) => { if (live() && $('#s_ob')) $('#s_ob').innerHTML = `<div class="card muted" style="font-size:13px">호가를 못 받았습니다(${esc(e.message)})</div>`; });
  // 공시 → 경고 배지·일정·공시 목록
  try {
    const d = await api('disclosure', { code, size: 40 }, 5 * 60e3);
    if (!live()) return;
    const B = EV.badges(d.items, 20);
    if ($('#s_warn')) $('#s_warn').innerHTML = B.length ? `<div class="card warnbadges">${B.map((b) => `<span class="wbadge ${b.kind}">${b.kind === 'risk' ? '🚨' : '⚠️'} ${esc(b.label)}</span>`).join('')}<div class="muted" style="font-size:12px;margin-top:4px">최근 20일 거래소 시장조치 공시 기준: ${B.map((b) => `${esc(stripCo(b.title))}(${b.date.slice(5, 10).replace('-', '/')})`).join(' · ')}</div></div>` : '';
    if ($('#s_disc')) { $('#s_disc').innerHTML = discHtml(code, d.items); bindDisc($('#s_disc'), code); }
  } catch (e) { if (live() && $('#s_disc')) $('#s_disc').innerHTML = `<div class="card muted" style="font-size:13px">공시를 못 받았습니다(${esc(e.message)})</div>`; }
}

function orderbookHtml(ob, m1) {
  const mx = Math.max(1, ...ob.sell.map((x) => x.qty || 0), ...ob.buy.map((x) => x.qty || 0));
  const bar = (x, side) => `<div class="obrow ${side}"><span class="obq">${side === 'sell' ? (x.qty || 0).toLocaleString('ko-KR') : ''}</span><span class="obp">${won(x.price)}<small class="${updn(ob.prevClose ? x.price - ob.prevClose : 0)}">${ob.prevClose ? pct((x.price / ob.prevClose - 1) * 100, 1) : ''}</small></span><span class="obq">${side === 'buy' ? (x.qty || 0).toLocaleString('ko-KR') : ''}</span><i style="${side === 'sell' ? 'left' : 'right'}:0;width:${((x.qty || 0) / mx) * 48}%"></i></div>`;
  const ratio = ob.totalBuy && ob.totalSell ? ob.totalBuy / ob.totalSell : null;
  // 체결 힘(근사): 오른 1분봉 거래량 ÷ 내린 1분봉 거래량 × 100 (진짜 체결강도는 한투 키 필요)
  let up = 0, dn = 0; for (let i = 1; i < m1.length; i++) { if (m1[i].c > m1[i - 1].c) up += m1[i].v; else if (m1[i].c < m1[i - 1].c) dn += m1[i].v; }
  const day = m1.length ? kDate(m1[m1.length - 1].t) : '';
  const str = dn ? (up / dn) * 100 : null;
  const om = ob.over, omName = om ? (om.type === 'PRE_MARKET' ? '장전(NXT 08:00~08:50)' : om.type === 'AFTER_MARKET' ? '저녁장(거래소·NXT ~20:00)' : om.type) : '';
  return `<div class="card"><h2>📊 호가·체결 힘 <span class="muted" style="font-size:12px;font-weight:400">${inSession(ob.status) ? '장중' : ob.status === 'OPEN' ? '저녁장(16~20시) 호가' : '장 마감 — 마지막 호가'}</span></h2>
    ${ob.trade && ob.trade !== 'TRADING' ? '<div class="card errbox" style="margin:0 0 8px">🚨 거래 정지 상태입니다</div>' : ''}
    <div class="ob">${ob.sell.filter((x) => x.price > 0).slice().sort((a, b) => b.price - a.price).map((x) => bar(x, 'sell')).join('')}${ob.buy.filter((x) => x.price > 0).slice().sort((a, b) => b.price - a.price).map((x) => bar(x, 'buy')).join('')}</div>
    <div class="grid3" style="margin-top:8px">
      <div class="stat"><div class="muted" style="font-size:11px">매도 잔량(5호가)</div><b class="dn" style="font-size:15px">${(ob.totalSell || 0).toLocaleString('ko-KR')}</b></div>
      <div class="stat"><div class="muted" style="font-size:11px">매수 잔량(5호가)</div><b class="up" style="font-size:15px">${(ob.totalBuy || 0).toLocaleString('ko-KR')}</b></div>
      <div class="stat"><div class="muted" style="font-size:11px">매수÷매도 잔량</div><b style="font-size:15px">${ratio ? ratio.toFixed(2) : '-'}</b></div></div>
    <div class="mkrow" style="border:0">${str == null ? '' : `<span class="lvtag ${str >= 120 ? 'lv-good' : str <= 80 ? 'lv-warn' : 'lv-info'}">${str >= 120 ? '매수 우위' : str <= 80 ? '매도 우위' : '비슷'}</span>`}<div class="mkbody"><b>체결 힘(1분봉 근사) ${str == null ? '-' : str.toFixed(0)}</b> <span class="muted" style="font-size:12px">${day} 정규장 · 100보다 크면 오를 때 거래가 더 많았음</span></div></div>
    ${om && om.price ? `<div class="zonebox zs">🌙 <b>${esc(omName)}</b> ${won(om.price)}원 <span class="${updn(om.pct)}">${pct(om.pct)}</span> <span class="muted" style="font-size:12px">${om.status === 'OPEN' ? '거래 중' : '마감'}${om.at ? ' · ' + kTime(Date.parse(om.at)) : ''}</span><div class="muted" style="font-size:12px">다음 날 시초가 분위기를 미리 보는 데 씀(거래량이 적어 크게 튈 수 있음)</div></div>` : ''}
    <div class="muted" style="font-size:11px;margin-top:6px">잔량은 언제든 취소될 수 있어 '허수'가 많습니다. 실시간 체결강도·10호가는 한국투자증권 키가 있으면 붙일 수 있습니다.</div></div>`;
}

function discHtml(code, items) {
  const L = (items || []).map((d) => ({ ...d, c: EV.classify(d.title) }));
  const ev = L.filter((d) => d.c.kind === 'event' || d.c.kind === 'dilution').slice(0, 8);
  const row = (d) => `<button class="drow" type="button" data-id="${d.id}"><span class="dk ${d.c.kind}">${esc(d.c.label)}</span><span class="dt">${esc(stripCo(d.title))}</span><span class="muted dd">${d.datetime.slice(2, 10).replace(/-/g, '.')}</span></button>`;
  return `${ev.length ? `<div class="card"><h2>📅 일정·이벤트 <span class="muted" style="font-size:12px;font-weight:400">공시에서 찾은 것</span></h2>${ev.map(row).join('')}<div class="muted" style="font-size:11px;margin-top:6px">‘결산실적공시 예고’는 실적 발표 날짜, ‘기준일 설정’은 배당·권리 받을 주주를 정하는 날입니다. 정확한 날짜는 공시 원문을 눌러 확인.</div></div>` : ''}
    <div class="card"><h2>📢 공시 <span class="muted" style="font-size:12px;font-weight:400">최근 ${L.length}건 · 누르면 원문</span></h2>${L.slice(0, 20).map(row).join('') || '<div class="muted">공시가 없습니다.</div>'}<div id="d_body"></div></div>`;
}
function bindDisc(host, code) {
  host.querySelectorAll('[data-id]').forEach((b) => (b.onclick = async () => {
    const box = b.closest('.card').querySelector('#d_body') || host.querySelector('#d_body');
    host.querySelectorAll('.drow').forEach((x) => x.classList.toggle('sel', x === b));
    box.innerHTML = loading('공시 원문을 받는 중…');
    try { const d = await api('disclosureBody', { code, id: b.dataset.id }, 3600e3); if (!b.classList.contains('sel')) return; box.innerHTML = `<div class="dbody">${esc(d.text || '내용 없음')}</div><a class="btn small" href="https://m.stock.naver.com/domestic/stock/${code}/disclosure" target="_blank" rel="noopener">네이버 공시에서 보기</a>`; box.scrollIntoView({ block: 'nearest' }); }
    catch (e) { if (b.classList.contains('sel')) box.innerHTML = errBox(e); }
  }));
}

async function drawAlertCard(code, name, P, price, live) {
  const host = $('#s_alert'); if (!host || !live()) return; // 보내는 동안 다른 종목으로 갔으면 그리지 않음
  const rules = (await getRules()).filter((r) => r.code === code), keyOn = !!(await KV.get('alertKey', ''));
  const b1 = P.buys && P.buys[0] ? P.buys[0].p : KS.rnd(price * 0.95, -1), t1 = P.sells && P.sells[0] ? P.sells[0].p : KS.rnd(price * 1.05, 1);
  host.innerHTML = `<div class="card"><h2>🔔 알림 (디스코드)</h2>
    ${keyOn ? '' : '<div class="muted" style="font-size:12px;margin-bottom:6px">아직 디스코드 연결 전 — 🧮 도구 → 🔔 디스코드 알림에서 연결하면 아래 알림이 디스코드로 옵니다.</div>'}
    ${rules.length ? rules.map((r) => `<div class="row spread srow"><span>${esc(RULE_TXT(r))}${r.firedAt ? ' <span class="cbadge">보냄</span>' : ''}</span><button class="btn small" type="button" data-del="${esc(r.id)}">✕</button></div>`).join('') : '<div class="muted" style="font-size:13px">이 종목 알림이 없습니다.</div>'}
    <div class="calcgrid" style="margin-top:8px">
      <div><label>가격이 이 위로 가면</label><div class="row"><input id="a_up" type="number" inputmode="numeric" value="${t1}"><button class="btn small" type="button" data-add="above">추가</button></div><div class="hint">기본값: 1차 목표</div></div>
      <div><label>가격이 이 아래로 오면</label><div class="row"><input id="a_dn" type="number" inputmode="numeric" value="${b1}"><button class="btn small" type="button" data-add="below">추가</button></div><div class="hint">기본값: 1차 매수 검토가</div></div>
      <div><label>진입 점수가 이 이상이면(장 마감 뒤)</label><div class="row"><input id="a_sc" type="number" inputmode="numeric" value="60"><button class="btn small" type="button" data-add="score">추가</button></div></div>
      <div><label>조건검색에 걸리면(장 마감 뒤)</label><div class="row"><select id="a_cd"><option value="">아무 조건이나</option>${Object.entries(KS.PRESETS).map(([k, p]) => `<option value="${k}">${esc(p.name)}</option>`).join('')}</select><button class="btn small" type="button" data-add="cond">추가</button></div></div>
    </div><div class="muted" style="font-size:11px;margin-top:6px">한 번 보내면 꺼집니다(다시 받으려면 지우고 새로 추가). 가격은 10분마다 확인해서 순간적으로 닿았다 돌아온 건 놓칠 수 있습니다. 관심 종목의 새 공시도 같이 옵니다.</div></div>`;
  host.querySelectorAll('[data-add]').forEach((b) => (b.onclick = async () => {
    const t = b.dataset.add, v = t === 'above' ? +$('#a_up').value : t === 'below' ? +$('#a_dn').value : t === 'score' ? +$('#a_sc').value : 0;
    if ((t === 'above' || t === 'below' || t === 'score') && !(v > 0)) { toast('값을 넣어 주세요'); return; }
    const all = await getRules(); if (all.length >= 60) { toast('알림은 60개까지입니다'); return; }
    b.disabled = true; b.textContent = '저장 중…'; // 보내는 동안(최대 30초) 또 눌러 두 번 등록되지 않게
    all.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), code, name, type: t, v, conds: t === 'cond' && $('#a_cd').value ? [$('#a_cd').value] : [], once: true });
    await KV.set('alertRules', all); await syncAlerts(); drawAlertCard(code, name, P, price, live);
  }));
  host.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { await KV.set('alertRules', (await getRules()).filter((r) => r.id !== b.dataset.del)); await syncAlerts(true); drawAlertCard(code, name, P, price, live); }));
}

/* ───────── 🧮 도구: 디스코드 알림 연결 ───────── */
async function renderAlertTools(host) {
  const key = await KV.get('alertKey', ''), rules = await getRules(), O = await KV.get('alertOpts', { disc: true, warnOnly: false });
  host.innerHTML = `<h2>🔔 디스코드 알림</h2>
    <div class="muted" style="font-size:13px;line-height:1.6">가격 도달·진입 점수·조건검색·관심 종목 새 공시(투자경고 등 포함)를 디스코드로 받습니다. 내 구글 스크립트가 평일 07:50~20:10에 10분마다 확인합니다.</div>
    <details${key ? '' : ' open'} style="margin-top:6px"><summary><b>처음 한 번 연결하기</b></summary><ol class="steps">
      <li>크롬(PC)에서 <a href="https://script.google.com/home/projects/1yMo-60EAPWf6ly51Ju7JkbijYZQipKApmP4YQN95Jpu07XDARAeTrQFT/edit" target="_blank" rel="noopener">한국 주식 중계 프로젝트</a> 열기</li>
      <li>위쪽 함수 칸에서 <b>알림준비</b> 고르고 ▶ 실행 → 권한 허용(처음 한 번)</li>
      <li>아래 실행 로그의 <b>앱 키</b>를 복사해 아래 칸에 붙여 넣기</li>
      <li>디스코드 채널 설정 → 연동 → 웹후크 → 새 웹후크 → <b>웹후크 URL 복사</b> → 아래 칸에 붙여 넣기 → 저장</li></ol></details>
    <label>앱 키</label><input id="al_key" value="${esc(key)}" placeholder="알림준비 실행 로그에 나온 20자리" autocomplete="off">
    <label>디스코드 웹후크 주소 (저장하면 스크립트에만 보관, 앱에는 남기지 않음)</label><input id="al_hook" placeholder="https://discord.com/api/webhooks/…" autocomplete="off">
    <div class="chips" style="margin-top:8px;flex-wrap:wrap"><button class="chip${O.disc ? ' on' : ''}" type="button" id="al_disc">관심 종목 새 공시 받기</button><button class="chip${O.warnOnly ? ' on' : ''}" type="button" id="al_warn">경고·주의 공시만</button></div>
    <div class="row wrap" style="margin-top:8px"><button class="btn primary" id="al_save" type="button">💾 저장·연결</button><button class="btn" id="al_test" type="button">📨 시험 보내기</button><button class="btn" id="al_stat" type="button">상태 보기</button></div>
    <div id="al_msg" class="muted" style="margin-top:6px;font-size:13px"></div>
    <h4>알림 목록 (${rules.length}개)</h4>${rules.length ? rules.map((r) => `<div class="row spread srow"><a href="#/c/${r.code}">${esc(r.name || r.code)} · ${esc(RULE_TXT(r))}${r.firedAt ? ' <span class="cbadge">보냄</span>' : ''}</a><button class="btn small" type="button" data-del="${esc(r.id)}">✕</button></div>`).join('') : '<div class="muted" style="font-size:13px">종목 분석 화면의 🔔 알림에서 추가하세요.</div>'}`;
  const msg = (t) => { $('#al_msg').innerHTML = t; };
  const toggle = async (k, id) => { O[k] = !O[k]; await KV.set('alertOpts', O); $('#' + id).classList.toggle('on', O[k]); };
  $('#al_disc').onclick = () => toggle('disc', 'al_disc'); $('#al_warn').onclick = () => toggle('warnOnly', 'al_warn');
  const showStatus = (d) => msg(`${d.webhook ? '✅ 디스코드 연결됨' : '❌ 웹후크 없음'} · ${d.trigger ? '✅ 10분 확인 켜짐' : '❌ 10분 확인 꺼짐(알림준비 실행 필요)'} · 스크립트 알림 ${d.rules.length}개 · 관심 ${d.watch.length}개${d.lastRun ? ' · 마지막 확인 ' + kTime(Date.parse(d.lastRun)) : ''}${d.lastErr ? `<br><span style="color:var(--red)">최근 오류: ${esc(d.lastErr)}</span>` : ''} · 업종 기록 ${d.sectorDays}일`);
  $('#al_save').onclick = async () => {
    msg('보내는 중… (최대 30초)'); await KV.set('alertKey', $('#al_key').value.trim());
    try { const h = $('#al_hook').value.trim(); if (h) { await relayPost('setWebhook', { url: h }); $('#al_hook').value = ''; } const d = await syncAlerts(true, true); if (d) showStatus(d); else msg('앱 키를 넣어 주세요'); }
    catch (e) { msg(`<span style="color:var(--red)">❌ ${esc(e.message)}</span>`); }
  };
  $('#al_test').onclick = async () => { msg('보내는 중… (최대 30초)'); try { const d = await relayPost('test'); msg(d.sent ? '✅ 보냈습니다. 디스코드를 확인하세요' : '❌ 웹후크가 없거나 보내지 못했습니다'); } catch (e) { msg(`<span style="color:var(--red)">❌ ${esc(e.message)}</span>`); } };
  $('#al_stat').onclick = async () => { msg('확인 중… (최대 30초)'); try { showStatus(await relayPost('status')); } catch (e) { msg(`<span style="color:var(--red)">❌ ${esc(e.message)}</span>`); } };
  host.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { await KV.set('alertRules', (await getRules()).filter((r) => r.id !== b.dataset.del)); await syncAlerts(true); renderAlertTools(host); }));
}

/* ───────── 관심 종목 경고 배지 ───────── */
async function watchBadges(W, live) {
  await pool(W, 4, async (w) => {
    const d = await api('disclosure', { code: w.code, size: 15 }, 10 * 60e3); if (!live()) return;
    const B = EV.badges(d.items, 20), el = document.querySelector(`[data-wb="${w.code}"]`);
    if (el && B.length) el.innerHTML = B.map((b) => `<span class="wbadge ${b.kind}">${b.kind === 'risk' ? '🚨' : '⚠️'} ${esc(b.label)}</span>`).join('');
  });
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { await fn(items[k], k); } catch { /* 한 종목 실패는 넘어감 */ } } })); }

/* ───────── 업종 흐름 기록 ───────── */
// 스크립트가 장 마감 뒤 하루 한 번 남긴 기록 + 이 폰이 시장 화면을 열 때 남긴 기록을 합침
async function sectorHistory(M) {
  let server = []; try { server = (await api('sectorHist', {}, 30 * 60e3)).days || []; } catch { server = []; }
  const local = await KV.get('secLocal', []);
  if (M && M.sectorsUp && M.kospi && M.kospi.bizdate) { // 오늘 화면에서 본 상·하위 업종도 기록(전체 목록이 아니라 상·하위 6개씩)
    const d = M.kospi.bizdate, s = {}; [...M.sectorsUp, ...M.sectorsDown].forEach((x) => { s[x.no] = [x.name, x.pct]; });
    const i = local.findIndex((x) => x.d === d); if (i >= 0) local[i] = { d, s, part: true }; else local.push({ d, s, part: true });
    while (local.length > 40) local.shift(); KV.set('secLocal', local);
  }
  const by = new Map(); local.forEach((x) => by.set(x.d, x)); server.forEach((x) => by.set(x.d, x)); // 스크립트 기록(전체)이 우선
  return [...by.values()].sort((a, b) => a.d.localeCompare(b.d));
}
function sectorHistHtml(days) {
  if (days.length < 2) return `<div class="card"><h2>📈 업종 흐름 기록</h2><div class="muted" style="font-size:13px">기록이 ${days.length}일치뿐입니다. 하루에 한 번씩 쌓이며(디스코드 알림을 켜 두면 스크립트가 장 마감 뒤 자동 기록), 2일 이상부터 며칠째 강한/약한 업종을 보여 줍니다.</div></div>`;
  const recent = days.slice(-10), names = {}, stat = {};
  recent.forEach((day, k) => Object.entries(day.s).forEach(([no, [nm, p]]) => { names[no] = nm; (stat[no] = stat[no] || { up: 0, dn: 0, sum: 0, n: 0, seq: [] }); const st = stat[no]; st.sum += p || 0; st.n++; st.seq[k] = p; }));
  const streak = (seq, sign) => { let c = 0; for (let k = recent.length - 1; k >= 0; k--) { const p = seq[k]; if (p == null || (sign > 0 ? p <= 0 : p >= 0)) break; c++; } return c; };
  const rows = Object.entries(stat).map(([no, s]) => ({ no, name: names[no], sum: s.sum, n: s.n, up: streak(s.seq, 1), dn: streak(s.seq, -1) }));
  const strong = rows.filter((r) => r.n >= 2).sort((a, b) => b.up - a.up || b.sum - a.sum).slice(0, 6), weak = rows.filter((r) => r.n >= 2).sort((a, b) => b.dn - a.dn || a.sum - b.sum).slice(0, 6);
  const li = (r, up) => `<button class="secchip ${up ? 'up' : 'dn'}" type="button" data-grp="industry:${r.no}" data-name="${esc(r.name)}">${esc(r.name)} <b>${up ? r.up : r.dn}일째</b> <span class="muted">${pct(r.sum, 1)}</span></button>`;
  return `<div class="card"><h2>📈 업종 흐름 기록 <span class="muted" style="font-size:12px;font-weight:400">최근 ${recent.length}거래일</span></h2>
    <div class="muted" style="font-size:12px">며칠째 오르는 업종(합계 등락)</div><div class="secwrap">${strong.map((r) => li(r, true)).join('')}</div>
    <div class="muted" style="font-size:12px;margin-top:6px">며칠째 내리는 업종</div><div class="secwrap">${weak.map((r) => li(r, false)).join('')}</div>
    <div class="muted" style="font-size:11px;margin-top:6px">여러 날 강한 업종은 돈이 계속 들어오는 곳(순환매 확인용). 너무 오래 오른 업종은 쉬어 갈 수 있습니다.${days.some((x) => x.part) ? ' 폰에서 남긴 날은 상·하위 업종만 기록돼 있습니다.' : ''}</div></div>`;
}
