/* 공시 제목으로 종류 나누기 — 앱과 중계(알림) 스크립트가 같이 씀(계산만)
 * 네이버 공시 목록(KOSCOM)에는 거래소 시장조치(투자주의·경고·위험, 공매도 과열, 단기과열, 관리종목)도 함께 들어온다.
 * 제목만 보고 나누므로 틀릴 수 있다. 정확한 내용은 공시 원문으로 확인.
 */
'use strict';

const EV = (() => {
  // 위에서부터 먼저 맞는 것 하나만
  const RULES = [
    ['release', '해제', /지정\s*해제|해제\s*$|해제\(|지정해제/],
    ['risk', '거래정지', /매매거래\s*정지|거래정지|매매정지/],
    ['risk', '상장폐지·관리', /상장폐지|관리종목|상장적격성|실질심사|개선기간/],
    ['risk', '투자위험', /투자위험/],
    ['risk', '투자경고', /투자경고종목\s*지정(?!예고)|투자경고종목지정(?!예고)/],
    ['risk', '불성실·감사', /불성실공시|감사의견|의견거절|한정|횡령|배임|회생절차|부도|자본잠식/],
    ['caution', '공매도 과열', /공매도\s*과열/],
    ['caution', '단기과열', /단기과열/],
    ['caution', '투자주의·예고', /투자주의|지정예고|소수계좌|매수관여|투자유의/],
    ['dilution', '증자·사채(희석)', /유상증자|전환사채|신주인수권|교환사채|CB|BW|추가상장\(.*(전환|행사)/],
    ['event', '실적', /실적|결산|매출액\s*또는\s*손익/],
    ['event', '배당·권리', /배당|주주명부폐쇄|기준일|권리락|무상증자/],
    ['event', '주주총회', /주주총회/],
    ['event', 'IR', /기업설명회|IR\s*개최|\(IR\)/],
    ['event', '분할·합병', /분할|합병|액면/],
    ['good', '자사주·소각', /자기주식\s*취득|자기주식취득|소각/],
    ['good', '수주·계약', /공급계약|판매.*계약|수주/],
  ];
  function classify(title) {
    const t = String(title || '');
    for (const [kind, label, re] of RULES) if (re.test(t)) return { kind, label };
    return { kind: 'normal', label: '기타' };
  }
  // 최근 공시로 지금 붙일 경고 배지(지정 뒤 해제 공시가 나오면 그 종류는 뺌)
  function badges(list, days) {
    days = days || 20;
    const cut = Date.now() - days * 86400e3, seen = new Set(), out = [];
    const sorted = (list || []).slice().sort((a, b) => String(b.datetime).localeCompare(String(a.datetime)));
    for (const d of sorted) {
      const t = Date.parse(d.datetime); if (!(t >= cut)) continue;
      const c = classify(d.title);
      if (c.kind === 'release') { if (/경고/.test(d.title)) seen.add('투자경고'); if (/위험/.test(d.title)) seen.add('투자위험'); if (/공매도/.test(d.title)) seen.add('공매도 과열'); if (/관리/.test(d.title)) seen.add('상장폐지·관리'); continue; }
      if ((c.kind === 'risk' || c.kind === 'caution') && !seen.has(c.label)) { seen.add(c.label); out.push({ ...c, date: d.datetime, title: d.title }); }
    }
    return out;
  }
  return { classify, badges };
})();
