/**
 * Full-page screenshots with the installed Chrome (headless, DevTools protocol).
 *
 *   node scripts/gate/shoot.mjs <url> <out-prefix> [desktop|phone]
 *
 * Tall pages are captured in slices (<out-prefix>-1.jpg, -2.jpg, ...), since
 * Chrome refuses a single very tall capture.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, device = 'desktop'] = process.argv.slice(2);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, '--hide-scrollbars', '--no-first-run', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'shoot-'))}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((ts) => ts.find((t) => t.type === 'page')).catch(() => null);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const waiting = new Map();
  const events = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else if (m.method) events.push(m.method);
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

  const phone = device === 'phone';
  const width = phone ? 390 : 1440;
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
  if (phone) await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  await send('Page.navigate', { url });
  for (let i = 0; i < 300 && !events.includes('Page.loadEventFired'); i++) await sleep(200);
  // Scroll through once so lazy images load, then back to the top.
  const height = async () => (await send('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight', returnByValue: true })).result.result.value;
  const h0 = await height();
  for (let y = 0; y < h0; y += 800) { await send('Runtime.evaluate', { expression: `window.scrollTo(0, ${y})` }); await sleep(60); }
  await send('Runtime.evaluate', { expression: 'window.scrollTo(0, 0)' });
  await sleep(1500);
  const h = await height();
  const SLICE = 6000;
  const files = [];
  for (let y = 0, n = 1; y < h; y += SLICE, n++) {
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60, captureBeyondViewport: true, clip: { x: 0, y, width, height: Math.min(SLICE, h - y), scale: 0.5 } });
    if (!shot.result?.data) throw new Error(`capture failed: ${JSON.stringify(shot.error ?? shot)}`);
    writeFileSync(`${out}-${n}.jpg`, Buffer.from(shot.result.data, 'base64'));
    files.push(`${out}-${n}.jpg`);
  }
  console.log(JSON.stringify({ files, width, height: h }));
  ws.close();
} finally {
  chrome.kill();
}
