# 한국 주식 스캐너

코스피·코스닥 전용 웹 앱(PWA): 스캐너(조건검색)·차트·모든 기술 지표·진입 점수(0~100)·과거 같은 점수대 결과·분할 매수/매도 계획·외국인/기관 수급·뉴스·백테스트(전략 A~O)·모의 수익 계산기.

- 앱: https://simplevx-ai.github.io/korea-stock/
- 시세: 네이버 증권(비공식 주소) — 웹 앱에서 바로 부르면 막혀서 `relay/Code.gs`(구글 Apps Script 웹 앱)가 대신 받아 줌. 키 없음.
- 시험: `node tests/backtest.test.mjs` · 중계 만들기: `node relay/build.mjs`(relay/src.gs + signal.js + events.js → relay/Code.gs)
- 공부용 계산 결과이며 매매 권유가 아닙니다. 자동 주문 기능은 없습니다.
