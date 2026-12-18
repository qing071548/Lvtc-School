import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('.tmp/probe');
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: [
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    `--disk-cache-dir=${path.resolve('.tmp/pw-cache')}`,
  ],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
});
const page = await context.newPage();
const seen = [];
page.on('response', async (res) => {
  const url = res.url();
  const type = res.request().resourceType();
  if (/json|pano|preview|thumb|scene/i.test(url) || type === 'xhr' || type === 'fetch') {
    const entry = { url, status: res.status(), type };
    seen.push(entry);
  }
});
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('PAGE ERROR:', msg.text());
});
await page.goto('https://www.720yun.com/vr/2f6je0wyrw1', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);
const meta = await page.evaluate(() => ({
  data: window.data ?? null,
  json: window.json ?? null,
  title: document.title,
  bodyText: document.body.innerText.slice(0, 3000),
  resources: performance.getEntriesByType('resource').map((r) => r.name).filter((u) => /json|pano|preview|scene|tour\//i.test(u)).slice(0, 100),
}));
const jsonText = await page.evaluate(async (jsonPath) => {
  const r = await fetch('https://player-t.720static.com/' + jsonPath);
  return { status: r.status, text: await r.text() };
}, meta.json);
fs.writeFileSync(path.join(outDir, 'yun-page-meta.json'), JSON.stringify(meta, null, 2));
fs.writeFileSync(path.join(outDir, 'yun-responses.json'), JSON.stringify(seen, null, 2));
fs.writeFileSync(path.join(outDir, 'yun-scene-data.json'), jsonText.text);
await page.screenshot({ path: path.join(outDir, 'yun-page.png'), fullPage: false });
console.log('title:', meta.title, 'json:', meta.json);
console.log('scene json status', jsonText.status, 'bytes', jsonText.text.length);
console.log('body:', meta.bodyText.replace(/\s+/g, ' ').slice(0, 500));
console.log('resources:');
for (const u of meta.resources) console.log(' ', u);
console.log('responses:');
for (const r of seen) console.log(' ', r.status, r.type, r.url.slice(0, 240));
await browser.close();
