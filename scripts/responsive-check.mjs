import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.BASE_URL || "http://127.0.0.1:5050";
const executablePath = [
  process.env.CHROMIUM_PATH,
  "/opt/vm/preinstall/ms-playwright/chromium-1169/chrome-linux/chrome",
  "/usr/local/bin/chromium",
].filter(Boolean).find((candidate) => fs.existsSync(candidate));

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: [
    "--no-sandbox", "--disable-dev-shm-usage", "--enable-unsafe-swiftshader",
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist",
    "--hide-scrollbars",
  ],
});

const sizes = [
  { name: "laptop-1440x900", width: 1440, height: 900 },
  { name: "tablet-1024x900", width: 1024, height: 900 },
  { name: "mobile-390x844", width: 390, height: 844 },
];

let failed = 0;
for (const size of sizes) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, locale: "zh-CN" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${BASE}/?player=PlayMoreMC`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(() => document.querySelector("#playerName")?.textContent === "PlayMoreMC", null, { timeout: 30000 });
  await page.waitForSelector("#loadingOverlay", { state: "hidden", timeout: 30000 });
  await page.waitForTimeout(900);
  const info = await page.evaluate(() => {
    const r = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight };
    };
    return {
      viewport: [innerWidth, innerHeight],
      doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      viewer: r("#viewerZone"),
      stage: r(".stage-card"),
      lookup: r(".lookup-panel"),
      assets: r(".assets-panel"),
      dock: r(".control-dock"),
      hasHorizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
    };
  });
  const ok = !info.hasHorizontalOverflow && errors.length === 0;
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${size.name}`, JSON.stringify(info));
  const full = size.width < 500;
  await page.screenshot({ path: `/tmp/responsive-${size.name}${full ? "-full" : ""}.png`, fullPage: full });
  await context.close();
}

await browser.close();
if (failed) process.exitCode = 1;