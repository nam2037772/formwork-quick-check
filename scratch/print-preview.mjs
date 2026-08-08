/**
 * 인쇄/PDF 레이아웃 육안 확인용 미리보기 생성 (개발 전용, 앱 동작과 무관).
 *   node scratch/print-preview.mjs   →  scratch/print-preview.html
 *
 * 브라우저에서 열고 Ctrl+P 로 마지막 페이지 하단(제작정보·안내문·적용기준)이
 * 페이지번호·URL 과 겹치거나 잘리지 않는지 확인한다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

const html = readFileSync(join(root, 'index.html'), 'utf-8');
const css = readFileSync(join(root, 'src', 'styles.css'), 'utf-8');

const window = new Window({ url: 'http://localhost:5173/' });
const { document } = window;

// app.js 는 <script> 로 다시 읽지 않고 직접 import 한다
document.write(html.replace(/<script[\s\S]*?<\/script>/g, ''));

for (const key of [
  'window', 'document', 'Event', 'CustomEvent', 'Node', 'Element', 'HTMLElement',
  'SVGElement', 'DocumentFragment', 'getComputedStyle',
]) {
  Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
}

await import(new URL('../src/app.js', import.meta.url).href);

const $ = (id) => document.getElementById(id);
const set = (id, v) => {
  $(id).value = String(v);
  $(id).dispatchEvent(new window.Event('input', { bubbles: true }));
};

// 수평연결재까지 나오는 조건으로 보고서를 가장 길게 뽑는다
set('supportHeight', 3700);
$('review-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));

// 인쇄 시 펼쳐지는 <details> 를 미리 펼쳐 실제 인쇄본과 같은 분량으로 만든다
for (const d of document.querySelectorAll('#result details')) d.setAttribute('open', '');

writeFileSync(
  join(here, 'print-preview.html'),
  `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>인쇄 미리보기 — 거푸집·동바리 간편 구조검토</title>
<style>${css}</style></head>
<body>${document.body.innerHTML}</body></html>`,
  'utf-8',
);

console.log('scratch/print-preview.html 생성 — 브라우저에서 열고 Ctrl+P 로 확인하십시오.');
await window.happyDOM.close();
