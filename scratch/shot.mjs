/**
 * 개발 전용 — 실제 브라우저(Chrome)로 페이지를 열어 스크린샷을 남긴다.
 *   node scratch/shot.mjs <url> <out.png> [screen|print] [width] [maxHeight]
 *
 * CDP(Chrome DevTools Protocol)만 사용하며 추가 의존성을 설치하지 않는다.
 * `print` 를 주면 인쇄 미디어를 에뮬레이션하므로 @media print 레이아웃을 그대로 볼 수 있다.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, media = 'screen', width = '1100', maxHeight = '20000', script = '', clipY = '0'] =
  process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node scratch/shot.mjs <url> <out.png> [screen|print] [width] [maxHeight]');
  process.exit(1);
}

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => existsSync(p));
if (!CHROME) throw new Error('Chrome/Edge 실행 파일을 찾지 못했습니다.');

const profile = mkdtempSync(join(tmpdir(), 'fqc-shot-'));
const port = 9200 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  `--user-data-dir=${profile}`,
  `--remote-debugging-port=${port}`,
  'about:blank',
]);
chrome.stderr.on('data', () => {});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function targetWs() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* 아직 안 떴다 */
    }
    await wait(250);
  }
  throw new Error('Chrome DevTools 에 연결하지 못했습니다.');
}

const ws = new WebSocket(await targetWs());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));

let id = 0;
const pending = new Map();
const events = [];
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method) {
    events.push(msg.method);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    id += 1;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: Number(width),
  height: 1400,
  deviceScaleFactor: 1,
  mobile: false,
});
if (media === 'print') await send('Emulation.setEmulatedMedia', { media: 'print' });

await send('Page.navigate', { url });
await wait(2500);

// 화면 조작이 필요한 경우 (탭 전환·검토 실행 등)
if (script) {
  const r = await send('Runtime.evaluate', { expression: script, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(`스크립트 오류: ${r.exceptionDetails.text}`);
  await wait(800);
}

const { result } = await send('Runtime.evaluate', {
  expression: 'JSON.stringify({h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth})',
  returnByValue: true,
});
const size = JSON.parse(result.value);
const y = Number(clipY);
const height = Math.min(Number(maxHeight), Math.max(0, size.h - y));

const shot = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: true,
  clip: { x: 0, y, width: Number(width), height, scale: 1 },
});
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log(`${out} (${size.w}×${size.h} → ${Number(width)}×${height}, media=${media})`);

ws.close();
chrome.kill();
