/**
 * 조립도 육안 확인용 미리보기 생성 (개발 전용, 앱 동작과 무관).
 *   node scratch/preview.mjs   →  scratch/preview.html
 */
import { writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { review } from '../src/engine.js';
import { renderAssembly } from '../src/assembly.js';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '..', 'src', 'styles.css'), 'utf-8');

const CASES = [
  {
    title: '대표조건 — 슬래브 150 / 장선 @300 / 멍에 @600 / 동바리 @900 / H=3,960',
    input: {
      slabThickness_mm: 150,
      supportHeight_mm: 3960,
      plywoodThickness_mm: 12,
      joistSection: '84x84',
      joistSpacing_mm: 300,
      bearerSection: '84x84',
      bearerSpacing_mm: 600,
      supportSpacing_mm: 900,
    },
  },
  {
    title: '수평연결재 비대상 — H=3,200',
    input: {
      slabThickness_mm: 150,
      supportHeight_mm: 3200,
      plywoodThickness_mm: 12,
      joistSection: '84x84',
      joistSpacing_mm: 300,
      bearerSection: '84x84',
      bearerSpacing_mm: 600,
      supportSpacing_mm: 900,
    },
  },
  {
    title: '부적정 — 슬래브 400 / 장선 @500 / 멍에 @1,200 / 동바리 @1,800',
    input: {
      slabThickness_mm: 400,
      supportHeight_mm: 3960,
      plywoodThickness_mm: 12,
      joistSection: '84x84',
      joistSpacing_mm: 500,
      bearerSection: '84x84',
      bearerSpacing_mm: 1200,
      supportSpacing_mm: 1800,
    },
  },
];

const body = CASES.map(
  ({ title, input }) =>
    `<section class="assembly" open style="display:block"><h2 style="font-size:1rem">${title}</h2>` +
    `<div class="assembly-body">${renderAssembly(input, review(input))}</div></section>`,
).join('');

writeFileSync(
  join(here, 'preview.html'),
  `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>조립도 미리보기</title><style>${css}</style></head>
<body><main>${body}</main></body></html>`,
  'utf-8',
);
console.log('scratch/preview.html 생성');
