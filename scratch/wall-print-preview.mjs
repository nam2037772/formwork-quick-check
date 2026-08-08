/**
 * 벽체 유로폼 — 인쇄/PDF 레이아웃 육안 확인용 미리보기 생성 (개발 전용).
 *   node scratch/wall-print-preview.mjs   →  scratch/wall-print-preview.html
 *
 * 브라우저에서 열고 Ctrl+P 로 A4 보고서 레이아웃을 확인한다.
 * (조립도 SVG 가 잘리지 않는지, 계산과정이 페이지 경계에서 끊기지 않는지)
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

// 벽체 화면으로 전환
$('mode-wall').dispatchEvent(new window.Event('click', { bubbles: true }));

// 보고서가 가장 길게 나오는 조건 — 부적정 + 검토보류 + 개선안이 모두 실린다
set('wallHeight', 3.0);
set('wallPourRate', 1.0);
set('wallTemperature', 20);
set('wallWaleSpacing', 600);
set('wallTieSpacingH', 900);
$('wall-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));

for (const d of document.querySelectorAll('#wall-result details')) d.setAttribute('open', '');

writeFileSync(
  join(here, 'wall-print-preview.html'),
  `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>인쇄 미리보기 — 벽체 유로폼 간편 구조검토</title>
<style>${css}</style></head>
<body>${document.body.innerHTML}</body></html>`,
  'utf-8',
);

console.log('scratch/wall-print-preview.html 생성 — 브라우저에서 열고 Ctrl+P 로 확인하십시오.');
await window.happyDOM.close();
