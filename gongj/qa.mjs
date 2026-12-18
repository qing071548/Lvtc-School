#!/usr/bin/env node
/**
 * Lightweight local QA driver (not required to run the site).
 * Requires playwright-core + Chrome, both already present in this workspace.
 *
 *   node gongj/qa.mjs
 *
 * Screenshots and report are written to .tmp/qa/. The dev server must be running.
 */

import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, ".tmp", "qa");
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.QA_BASE || "http://127.0.0.1:4173/";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const SLUGS = ["south-gate", "zhixing", "qingtong", "zhiqin", "track", "lake", "west-gate"];

const report = { startedAt: new Date().toISOString(), base: BASE, runs: [] };
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader",
    `--disk-cache-dir=${path.join(ROOT, ".tmp", "pw-qa-cache")}`,
  ],
});

async function attachLogs(page, bucket) {
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      bucket.console.push({ type: msg.type(), text: msg.text().slice(0, 500) });
    }
  });
  page.on("pageerror", (error) => bucket.pageErrors.push(String(error).slice(0, 500)));
  page.on("requestfailed", (request) => {
    bucket.failedRequests.push(`${request.url()} — ${request.failure()?.errorText}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) bucket.badResponses.push(`${response.status()} ${response.url()}`);
  });
}

async function waitReady(page, timeout = 30000) {
  await page.waitForFunction(
    () => {
      const btn = document.getElementById("enter-btn");
      return Boolean(window.__yunshang) && btn && ((!btn.disabled && document.body.className.includes("is-entered")) === false ? true : true);
    },
    null,
    { timeout },
  ).catch(() => {});
  await page.waitForFunction(
    () => {
      const btn = document.getElementById("enter-btn");
      return btn && (!btn.disabled || document.getElementById("intro")?.classList.contains("is-leaving"));
    },
    null,
    { timeout },
  );
  await page.waitForTimeout(500);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function inspect(page) {
  return page.evaluate(() => {
    const y = window.__yunshang;
    const visibleHotspots = [...document.querySelectorAll(".hotspot")].filter((h) => h.classList.contains("is-visible"));
    const dock = document.querySelector(".dock");
    const spot = document.querySelector(".spot");
    const rect = (el) => (el ? { x: Math.round(el.getBoundingClientRect().x), y: Math.round(el.getBoundingClientRect().y), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) } : null);
    return {
      scene: y?.scene,
      view: y?.view ? { h: +y.view.h.toFixed(1), v: +y.view.v.toFixed(1), fov: +y.view.fov.toFixed(1), auto: y.view.auto, entered: y.view.entered } : null,
      mode: y?.mode,
      flight: y?.flight
        ? { x: +y.flight.x.toFixed(2), y: +y.flight.y.toFixed(2), z: +y.flight.z.toFixed(2), roll: +y.flight.roll.toFixed(3), active: y.flight.active, keys: y.flight.keys }
        : null,
      activeStop: document.querySelector(".stop.is-active")?.textContent?.replace(/\s+/g, " ").trim() || null,
      title: document.getElementById("spot-title")?.textContent,
      visibleHotspots: visibleHotspots.length,
      hotspotLabels: visibleHotspots.map((h) => h.querySelector(".hotspot__label")?.textContent?.trim()).filter(Boolean),
      hotspots: document.querySelectorAll(".hotspot").length,
      introLeaving: document.getElementById("intro")?.classList.contains("is-leaving"),
      introHidden: document.getElementById("intro")?.hidden,
      bodyClass: document.body.className,
      dialogOpen: document.getElementById("about-dialog")?.open,
      viewport: { w: innerWidth, h: innerHeight },
      scroll: { bodyW: document.body.scrollWidth, docW: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
      rects: { dock: rect(dock), spot: rect(spot), topbar: rect(document.querySelector(".topbar")), rail: rect(document.querySelector(".rail")), flightHud: rect(document.getElementById("flight-hud")) },
    };
  });
}

/* ------------------------------- desktop -------------------------------- */
{
  const run = { name: "desktop-1440x900", console: [], pageErrors: [], failedRequests: [], badResponses: [], steps: [] };
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  });
  const page = await context.newPage();
  await attachLogs(page, run);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(1200);
  await snap(page, "01-intro-desktop.png");
  run.steps.push({ step: "intro", ...(await inspect(page)) });

  await page.locator("#enter-btn").click();
  await page.waitForTimeout(2500);
  await snap(page, "02-south-gate-desktop.png");
  run.steps.push({ step: "entered", ...(await inspect(page)) });

  // Keyboard drone flight: W forward, D strafe, Q/E vertical, Shift boost, then reset.
  const flight0 = await page.evaluate(() => ({ ...window.__yunshang.flight }));
  await page.keyboard.down("w");
  await page.waitForTimeout(1000);
  run.steps.push({ step: "flight-W", ...(await inspect(page)) });
  await snap(page, "02b-flight-w.png");
  await page.keyboard.up("w");
  await page.waitForTimeout(450);
  await page.keyboard.down("d");
  await page.waitForTimeout(700);
  run.steps.push({ step: "flight-D", ...(await inspect(page)) });
  await page.keyboard.up("d");
  await page.waitForTimeout(400);
  await page.keyboard.down("q");
  await page.waitForTimeout(550);
  await page.keyboard.up("q");
  await page.waitForTimeout(300);
  run.steps.push({ step: "flight-Q", ...(await inspect(page)) });
  await page.keyboard.down("e");
  await page.waitForTimeout(650);
  await page.keyboard.up("e");
  await page.waitForTimeout(300);
  run.steps.push({ step: "flight-QE", ...(await inspect(page)) });
  await page.keyboard.down("Shift");
  await page.keyboard.down("w");
  await page.waitForTimeout(500);
  run.steps.push({ step: "flight-boost", ...(await inspect(page)) });
  await page.keyboard.up("w");
  await page.keyboard.up("Shift");
  await page.waitForTimeout(450);
  await page.locator("#reset-tool-btn").click();
  await page.waitForTimeout(1000);
  run.steps.push({ step: "flight-reset", ...(await inspect(page)), flight0 });

  // Drag to look around.
  const beforeDrag = await page.evaluate(() => ({ ...window.__yunshang.view }));
  await page.mouse.move(720, 410);
  await page.mouse.down();
  await page.mouse.move(460, 430, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  const afterDrag = await page.evaluate(() => ({ ...window.__yunshang.view }));
  run.steps.push({ step: "drag", before: beforeDrag, after: afterDrag });

  // Wheel zoom.
  await page.mouse.move(720, 420);
  await page.mouse.wheel(0, -480);
  await page.waitForTimeout(700);
  const afterWheel = await page.evaluate(() => ({ ...window.__yunshang.view }));
  run.steps.push({ step: "wheel", after: afterWheel });

  await page.locator("#reset-tool-btn").click();
  await page.waitForTimeout(900);
  run.steps.push({ step: "reset", ...(await inspect(page)) });

  // Next-button journey to Zhangxing.
  await page.locator("#next-btn").click();
  await page.waitForFunction(() => window.__yunshang.scene === "zhixing", null, { timeout: 20000 });
  await page.waitForTimeout(2600);
  await snap(page, "03-zhixing-desktop.png");
  run.steps.push({ step: "next-button→zhixing", ...(await inspect(page)) });

  // Visit every stop through the public debug API and capture frames.
  for (const slug of SLUGS) {
    await page.evaluate((s) => window.__yunshang.goTo(s), slug);
    await page.waitForFunction((s) => window.__yunshang.scene === s && window.__yunshang.view.entered, slug, { timeout: 20000 });
    await page.waitForTimeout(2200);
    if (!["south-gate", "zhixing"].includes(slug)) {
      await snap(page, `route-${slug}.png`);
    }
    run.steps.push({ step: `goTo:${slug}`, ...(await inspect(page)) });
  }

  // Dock click: return to South Gate.
  await page.locator(".stop").first().click();
  await page.waitForFunction(() => window.__yunshang.scene === "south-gate", null, { timeout: 20000 });
  await page.waitForTimeout(1400);
  run.steps.push({ step: "dock-click→south-gate", ...(await inspect(page)) });

  // Hotspot click when one is on screen.
  const hs = page.locator(".hotspot.is-visible").first();
  if (await hs.count()) {
    const label = (await hs.textContent())?.trim();
    await hs.click({ force: true });
    await page.waitForTimeout(2600);
    run.steps.push({ step: `hotspot-click:${label}`, ...(await inspect(page)) });
  }

  // Auto orbit toggles.
  await page.locator("#auto-btn").click();
  await page.waitForTimeout(700);
  run.steps.push({ step: "auto-on", ...(await inspect(page)), auto: await page.evaluate(() => window.__yunshang.view.auto) });
  await page.locator("#auto-btn").click();
  await page.waitForTimeout(300);

  // About dialog.
  await page.locator("#about-btn").click();
  await page.waitForTimeout(500);
  await snap(page, "04-about-dialog-desktop.png");
  run.steps.push({ step: "about-open", ...(await inspect(page)) });
  await page.locator("#about-close").click();
  await page.waitForTimeout(300);
  run.steps.push({ step: "about-closed", ...(await inspect(page)) });

  // Deep-link target uses requested scene, no intro.
  const page2 = await context.newPage();
  const run2 = { name: "deep-link", console: [], pageErrors: [], failedRequests: [], badResponses: [], steps: [] };
  await attachLogs(page2, run2);
  await page2.goto(`${BASE}?scene=lake&intro=0`, { waitUntil: "domcontentloaded" });
  await page2.waitForFunction(() => window.__yunshang?.scene === "lake" && window.__yunshang?.view.entered, null, { timeout: 30000 });
  await page2.waitForTimeout(1800);
  await snap(page2, "05-deeplink-lake.png");
  run2.steps.push({ step: "deep-link", ...(await inspect(page2)) });
  report.runs.push(run2);
  report.runs.push(run);
  await context.close();
}

/* --------------------------------- mobile -------------------------------- */
{
  const run = { name: "mobile-390x844", console: [], pageErrors: [], failedRequests: [], badResponses: [], steps: [] };
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  });
  const page = await context.newPage();
  await attachLogs(page, run);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(1000);
  await snap(page, "06-intro-mobile.png");
  run.steps.push({ step: "mobile-intro", ...(await inspect(page)) });
  await page.locator("#enter-btn").click();
  await page.waitForTimeout(2200);
  await snap(page, "07-south-gate-mobile.png");
  run.steps.push({ step: "mobile-entered", ...(await inspect(page)) });
  await page.evaluate(() => window.__yunshang.goTo("lake"));
  await page.waitForFunction(() => window.__yunshang.scene === "lake", null, { timeout: 20000 });
  await page.waitForTimeout(2300);
  await snap(page, "08-lake-mobile.png");
  run.steps.push({ step: "mobile-lake", ...(await inspect(page)) });
  await page.locator("#about-btn").click();
  await page.waitForTimeout(500);
  await snap(page, "09-about-mobile.png");
  run.steps.push({ step: "mobile-about", ...(await inspect(page)) });
  report.runs.push(run);
  await context.close();
}

/* -------------------------------- fallback ------------------------------- */
{
  const run = { name: "fallback", console: [], pageErrors: [], failedRequests: [], badResponses: [], steps: [] };
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    locale: "zh-CN",
  });
  const page = await context.newPage();
  await attachLogs(page, run);
  await page.goto(`${BASE}?fallback=1`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await waitReady(page);
  await page.locator("#enter-btn").click();
  await page.waitForFunction(() => window.__yunshang?.mode === "fallback" && window.__yunshang?.view.entered, null, { timeout: 20000 });
  await page.waitForTimeout(1400);
  await snap(page, "10-fallback-home.png");
  run.steps.push({ step: "fallback-entered", ...(await inspect(page)) });
  await page.evaluate(() => window.__yunshang.goTo("track"));
  await page.waitForTimeout(900);
  await snap(page, "11-fallback-track.png");
  run.steps.push({ step: "fallback-track", ...(await inspect(page)) });
  report.runs.push(run);
  await context.close();
}

fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
await browser.close();

for (const run of report.runs) {
  const issues = run.console.filter((c) => c.type === "error").length + run.pageErrors.length + run.failedRequests.length + run.badResponses.length;
  console.log(`\n== ${run.name} ==  issues:${issues}`);
  for (const step of run.steps) {
    if (step.step === "drag" || step.step === "wheel") {
      console.log(` ${step.step}:`, JSON.stringify(step.after || { before: step.before, after: step.after }).slice(0, 300));
    } else {
      console.log(` ${step.step}: scene=${step.scene} title=${step.title} mode=${step.mode} hotspots=${step.visibleHotspots}/${step.hotspots}${step.auto !== undefined ? ` auto=${step.auto}` : ""}${step.hotspotLabels?.length ? ` labels=${step.hotspotLabels.join(",")}` : ""} active=${step.activeStop} scroll=${JSON.stringify(step.scroll)}`);
    }
  }
  for (const c of run.console) console.log(` console[${c.type}]: ${c.text}`);
  for (const e of run.pageErrors) console.log(` pageError: ${e}`);
  for (const r of run.failedRequests) console.log(` failed: ${r}`);
  for (const r of run.badResponses) console.log(` bad: ${r}`);
}
