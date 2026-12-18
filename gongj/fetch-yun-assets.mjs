/**
 * 下载「2026年入秋的六安职业技术学院」720yun 全景素材。
 * 数据来源：https://www.720yun.com/vr/2f6je0wyrw1
 * 场景 JSON 由 probe-yun.mjs 在浏览器上下文中抓取，保存在 .tmp/probe/yun-scene-data.json。
 * 下载文件先进入 .tmp/yun-raw，再由 process-assets.py 处理成站点用的资源。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawDir = path.join(root, '.tmp', 'yun-raw');
const source = JSON.parse(fs.readFileSync(path.join(root, '.tmp/probe/yun-scene-data.json'), 'utf8'));
const CDN = 'https://ssl-panoimg140.720static.com';
const THUMB_CDN = 'https://thumb-t.720static.com';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36',
  Referer: 'https://www.720yun.com/',
};
const FACES = ['f', 'b', 'l', 'r', 'u', 'd'];

async function getBuffer(url, tries = 3) {
  let lastErr;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length < 1000) throw new Error(`response too small (${data.length} bytes)`);
      return data;
    } catch (err) {
      lastErr = err;
      if (i < tries) await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
  throw new Error(`${url} -> ${lastErr?.message}`);
}

const jobs = [];
for (const scene of source.scenes) {
  const sceneDir = path.join(rawDir, String(scene.id));
  fs.mkdirSync(sceneDir, { recursive: true });
  for (const face of FACES) {
    jobs.push({
      url: `${CDN}${scene.path}/imgs/mobile_${face}.jpg`,
      file: path.join(sceneDir, `mobile_${face}.jpg`),
    });
  }
  jobs.push({
    url: `${CDN}${scene.path}/imgs/preview.jpg`,
    file: path.join(sceneDir, 'preview.jpg'),
  });
  const thumbPath = scene.thumbUrl.replace(/\.png$/, '.png') +
    '?imageMogr2/auto-orient/thumbnail/640x640%3E';
  jobs.push({
    url: THUMB_CDN + thumbPath,
    file: path.join(rawDir, String(scene.id), 'thumb.img'),
  });
}

let cursor = 0;
let done = 0;
const failed = [];
async function worker() {
  while (cursor < jobs.length) {
    const index = cursor++;
    const job = jobs[index];
    if (fs.existsSync(job.file) && fs.statSync(job.file).size > 1000) {
      done++;
      continue;
    }
    try {
      const buf = await getBuffer(job.url);
      fs.writeFileSync(job.file, buf);
      done++;
      console.log(`[${done}/${jobs.length}] ${path.basename(path.dirname(job.file))}/${path.basename(job.file)} ${(buf.length / 1024).toFixed(0)} KB`);
    } catch (err) {
      failed.push({ url: job.url, error: String(err) });
      console.error('FAILED', job.url, String(err));
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
fs.writeFileSync(path.join(rawDir, 'download-report.json'), JSON.stringify({
  source: 'https://www.720yun.com/vr/2f6je0wyrw1',
  title: source.name,
  downloadedAt: new Date().toISOString(),
  files: jobs.length,
  failed,
}, null, 2));
if (failed.length) {
  console.error(`${failed.length} downloads failed`);
  process.exitCode = 1;
} else {
  console.log(`All ${jobs.length} source files are in ${rawDir}`);
}
