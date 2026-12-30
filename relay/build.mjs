// 중계 스크립트 만들기: relay/src.gs + signal.js(점수·조건) + events.js(공시 종류) + reg.js(정규장 값) → relay/Code.gs
// Apps Script에는 relay/Code.gs 하나만 붙여 넣는다. 실행: node relay/build.mjs
import fs from 'node:fs';
const root = new URL('..', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n').replace(/^'use strict';\n/m, '');
const out = `${read('relay/src.gs')}\n\n/* ═════════ 아래는 앱과 같은 계산 파일(자동으로 붙임 — 여기서 고치지 말고 signal.js·events.js·reg.js를 고친 뒤 node relay/build.mjs) ═════════ */\n${read('signal.js')}\n${read('events.js')}\n${read('reg.js')}\n`;
fs.writeFileSync(new URL('relay/Code.gs', root), out);
console.log('relay/Code.gs', out.length, '글자');
