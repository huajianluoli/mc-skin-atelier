import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.BASE_URL || "http://127.0.0.1:5050";
const SHOTS = path.join(root, "screenshots");
const EXPORTS = path.join(root, "exports");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(EXPORTS, { recursive: true });

const executableCandidates = [
  process.env.CHROMIUM_PATH,
  "/opt/vm/preinstall/ms-playwright/chromium-1169/chrome-linux/chrome",
  "/usr/local/bin/chromium",
].filter(Boolean);
const executablePath = executableCandidates.find((candidate) => fs.existsSync(candidate));
if (!executablePath) throw new Error("No Chromium executable found");

const results = [];
const check = (name, condition, detail = "") => {
  results.push({ name, passed: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

function readPng(filePath) {
  const png = PNG.sync.read(fs.readFileSync(filePath));
  let transparent = 0;
  let opaque = 0;
  let visible = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const a = png.data[i + 3];
    if (a === 0) transparent += 1;
    if (a === 255) opaque += 1;
    if (a > 200) visible += 1;
  }
  return { width: png.width, height: png.height, transparent, opaque, visible, png };
}

function inspectAlpha(filePath) {
  const info = readPng(filePath);
  let minX = info.width;
  let minY = info.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (info.png.data[(x + y * info.width) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { ...info, minX, minY, maxX, maxY };
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
  ],
});

const context = await browser.newContext({
  viewport: { width: 1600, height: 950 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  locale: "zh-CN",
});

const page = await context.newPage();
const consoleErrors = [];
const failedRequests = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(String(error)));
page.on("requestfailed", (request) => {
  failedRequests.push(`${request.method()} ${request.url()} — ${request.failure()?.errorText}`);
});

const waitForPlayer = async (name) => {
  await page.waitForFunction(
    (expected) => document.querySelector("#playerName")?.textContent?.trim().toLowerCase() === expected.toLowerCase(),
    name,
    { timeout: 30000 },
  );
  await page.waitForSelector("#loadingOverlay", { state: "hidden", timeout: 30000 });
  await page.waitForTimeout(450);
};

const waitForToastGone = async () => {
  await page.mouse.move(1120, 68);
  await page.waitForFunction(() => !document.querySelector("#toast").classList.contains("is-visible"), null, { timeout: 4500 }).catch(() => {});
  await page.waitForTimeout(180);
};

try {
  console.log("Opening", BASE);
  const response = await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
  check("首页 HTTP 200", response?.status() === 200, `status=${response?.status()}`);
  await waitForPlayer("PlayMoreMC");
  await page.waitForTimeout(800);

  const webglInfo = await page.evaluate(() => {
    const canvas = document.querySelector("#skinCanvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    return {
      webgl: Boolean(gl),
      renderer: gl ? gl.getParameter(gl.RENDERER) : null,
      canvasCss: [canvas.clientWidth, canvas.clientHeight],
      canvasBuffer: [canvas.width, canvas.height],
      errorBannerHidden: document.querySelector("#errorBanner").hidden,
      title: document.title,
    };
  });
  check("WebGL 上下文可用", webglInfo.webgl, `renderer=${webglInfo.renderer}`);
  check("无 WebGL 错误提示", webglInfo.errorBannerHidden, JSON.stringify(webglInfo.errorBannerHidden));

  const layoutInfo = await page.evaluate(() => {
    const rect = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), bottom: Math.round(r.bottom), scrollH: el.scrollHeight, clientH: el.clientHeight };
    };
    return {
      viewport: [window.innerWidth, window.innerHeight],
      bodyScroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      lookup: rect(".lookup-panel"),
      stage: rect(".stage-column"),
      assets: rect(".assets-panel"),
      viewer: rect("#viewerZone"),
      model: document.querySelector("#specModel").textContent,
      back: document.querySelector("#specBack").textContent,
      assetCount: document.querySelector("#assetCount").textContent,
      paletteCount: document.querySelectorAll("#palette i").length,
    };
  });
  console.log("LAYOUT", JSON.stringify(layoutInfo));
  check("页面无横向溢出", layoutInfo.bodyScroll[0] <= layoutInfo.viewport[0], `scrollW=${layoutInfo.bodyScroll[0]} viewportW=${layoutInfo.viewport[0]}`);
  check("PlayMoreMC 模型识别为 Slim", layoutInfo.model === "SLIM 3PX", layoutInfo.model);
  check("PlayMoreMC 披风已装备", layoutInfo.back === "CAPE", layoutInfo.back);
  check("贴图计数 2 / 2", layoutInfo.assetCount === "2 / 2", layoutInfo.assetCount);
  check("色板提取 6 色", layoutInfo.paletteCount === 6, `count=${layoutInfo.paletteCount}`);
  check("左栏无滚动溢出", layoutInfo.lookup.scrollH <= layoutInfo.lookup.clientH + 1, `${layoutInfo.lookup.scrollH}/${layoutInfo.lookup.clientH}`);
  check("右栏无滚动溢出", layoutInfo.assets.scrollH <= layoutInfo.assets.clientH + 1, `${layoutInfo.assets.scrollH}/${layoutInfo.assets.clientH}`);

  // 0) 回归：官方档案已装备披风时，不能因为另一个档案源响应更快或缓存较旧而漏掉
  for (const friend of ["Khalil_ntonia", "Fm_Google"]) {
    const apiResponse = await fetch(`${BASE}/api/player/${friend}`);
    const payload = await apiResponse.json().catch(() => null);
    const profile = payload?.data;
    check(
      `${friend} 官方披风已识别`,
      apiResponse.ok && payload?.ok && profile?.source === "Mojang" && profile?.textures?.cape === true && profile?.cape?.width === 64 && profile?.cape?.height === 32,
      `status=${apiResponse.status} source=${profile?.source} cape=${JSON.stringify(profile?.cape && { w: profile.cape.width, h: profile.cape.height })}`,
    );
  }

  await page.screenshot({ path: path.join(SHOTS, "01-PlayMoreMC-home.png") });
  console.log("Saved 01-PlayMoreMC-home.png");

  // 1) 通过输入框搜索其他玩家，验证经典模型与无披风状态
  await page.fill("#playerInput", "Notch");
  await page.click("#searchBtn");
  await waitForPlayer("Notch");
  await waitForToastGone();
  const notch = await page.evaluate(() => ({
    model: document.querySelector("#specModel").textContent,
    back: document.querySelector("#specBack").textContent,
    badge: document.querySelector("#capeBadge").textContent,
    capeDisabled: document.querySelector('[data-equip="cape"]').disabled,
    emptyCapeShown: !document.querySelector("#capePreviewEmpty").hidden,
    assetCount: document.querySelector("#assetCount").textContent,
    url: location.search,
  }));
  console.log("NOTCH", JSON.stringify(notch));
  check("可搜索 Notch", notch.url.includes("Notch"), notch.url);
  check("无披风时显示空状态", notch.emptyCapeShown && notch.back === "NONE" && notch.badge === "未检测到披风", JSON.stringify(notch));
  await page.screenshot({ path: path.join(SHOTS, "04-Notch-empty-cape.png") });
  await page.waitForTimeout(250);

  // 2) 错误提示：不存在的玩家
  await page.evaluate(() => {
    const input = document.querySelector("#playerInput");
    input.value = "zzzzzz_not_a_real_mc_name_999";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.click("#searchBtn");
  const validationShown = await page.waitForSelector("#errorBanner:not([hidden])", { timeout: 4000 }).then(() => true).catch(() => false);
  const validationText = await page.textContent("#errorMessage");
  check("超长玩家名被前端校验拦截", validationShown && validationText.includes("3–16"), validationText);
  await page.fill("#playerInput", "NoSuchPlayer9281");
  await page.click("#searchBtn");
  const notFound = await page.waitForFunction(
    () => {
      const banner = document.querySelector("#errorBanner");
      return banner && !banner.hidden && /没有找到|没能拿到/.test(banner.textContent);
    },
    null,
    { timeout: 20000 },
  ).then(() => true).catch(() => false);
  check("不存在的玩家返回友好错误", notFound, await page.textContent("#errorMessage"));
  check("查询失败后保留上次档案", (await page.textContent("#playerName")) === "Notch", await page.textContent("#playerName"));

  // 3) 通过输入框重新搜索 PlayMoreMC
  await page.fill("#playerInput", "PlayMoreMC");
  await page.press("#playerInput", "Enter");
  await waitForPlayer("PlayMoreMC");
  await page.waitForTimeout(600);
  check("可通过输入框重新搜索 PlayMoreMC", (await page.textContent("#playerName")) === "PlayMoreMC");

  // 4) 背面展示披风
  await page.click('[data-view="back"]');
  await page.waitForTimeout(750);
  await waitForToastGone();
  await page.mouse.move(1120, 68);
  await page.screenshot({ path: path.join(SHOTS, "02-PlayMoreMC-back-cape.png") });
  console.log("Saved 02-PlayMoreMC-back-cape.png");
  check("披风切换激活", await page.getAttribute('[data-equip="cape"]', "aria-pressed") === "true");

  // 5) 鞘翅形态
  await page.click('[data-equip="elytra"]');
  await page.waitForTimeout(950);
  const elytra = await page.evaluate(() => ({
    back: document.querySelector("#specBack").textContent,
    pose: document.querySelector('#poseControl [aria-pressed="true"]')?.dataset.pose,
    equip: document.querySelector('#equipControl [aria-pressed="true"]')?.dataset.equip,
    elytraPressed: document.querySelector('[data-equip="elytra"]').getAttribute("aria-pressed"),
  }));
  console.log("ELYTRA", JSON.stringify(elytra));
  check("鞘翅形态激活", elytra.back === "ELYTRA" && elytra.equip === "elytra", JSON.stringify(elytra));
  check("鞘翅自动切换飞行姿态", elytra.pose === "fly", String(elytra.pose));
  await waitForToastGone();
  await page.mouse.move(1120, 68);
  await page.screenshot({ path: path.join(SHOTS, "03-PlayMoreMC-elytra.png") });
  console.log("Saved 03-PlayMoreMC-elytra.png");

  // 6) 导出透明底角色 PNG（当前为鞘翅飞行姿态）
  await page.click("#exportBtn");
  await page.waitForSelector("#exportMenu:not([hidden])");
  const renderDownloadPromise = page.waitForEvent("download", { timeout: 30000 });
  await page.click('[data-export="render"]');
  const renderDownload = await renderDownloadPromise;
  const renderPath = path.join(EXPORTS, "PlayMoreMC-elytra-preview.png");
  await renderDownload.saveAs(renderPath);
  await page.waitForTimeout(300);
  const renderPng = readPng(renderPath);
  check("导出透明底角色图 1200×1600", renderPng.width === 1200 && renderPng.height === 1600, `${renderPng.width}×${renderPng.height}`);
  check("角色图包含透明像素", renderPng.transparent > 500000, `transparent=${renderPng.transparent}`);
  check("角色图包含不透明角色像素", renderPng.visible > 10000, `visible=${renderPng.visible}`);
  const renderBounds = inspectAlpha(renderPath);
  check(
    "角色图完整落在画布内（四周留白）",
    renderBounds.minX > 12 && renderBounds.minY > 12 && renderBounds.maxX < 1187 && renderBounds.maxY < 1587,
    `bbox=${renderBounds.minX},${renderBounds.minY} → ${renderBounds.maxX},${renderBounds.maxY}`,
  );
  console.log("EXPORT_RENDER", JSON.stringify({ file: renderPath, bytes: fs.statSync(renderPath).size, transparent: renderPng.transparent, opaque: renderPng.opaque, visible: renderPng.visible, bbox: [renderBounds.minX, renderBounds.minY, renderBounds.maxX, renderBounds.maxY] }));

  // 7) 导出原始皮肤与披风 PNG
  const skinDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
  await page.click("#downloadSkinBtn");
  const skinDownload = await skinDownloadPromise;
  const skinPath = path.join(EXPORTS, "PlayMoreMC-skin.png");
  await skinDownload.saveAs(skinPath);
  const skinPng = readPng(skinPath);
  check("皮肤 PNG 导出 64×64", skinPng.width === 64 && skinPng.height === 64, `${skinPng.width}×${skinPng.height}`);

  const capeDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
  await page.click("#downloadCapeBtn");
  const capeDownload = await capeDownloadPromise;
  const capePath = path.join(EXPORTS, "PlayMoreMC-cape.png");
  await capeDownload.saveAs(capePath);
  const capePng = readPng(capePath);
  check("披风 PNG 导出 64×32", capePng.width === 64 && capePng.height === 32, `${capePng.width}×${capePng.height}`);

  // 8) 姿态、模型与外层切换
  await page.click('[data-pose="idle"]');
  await page.waitForTimeout(500);
  await page.click('[data-view="hero"]');
  await page.waitForTimeout(700);
  await page.click('[data-model="classic"]');
  check("可手动切换 Classic 模型", (await page.textContent("#specModel")) === "CLASSIC 4PX", await page.textContent("#specModel"));
  await page.click('[data-model="slim"]');
  check("可切回 Slim 模型", (await page.textContent("#specModel")) === "SLIM 3PX", await page.textContent("#specModel"));
  await page.click("#outerToggle");
  check("外层开关可关闭", await page.getAttribute("#outerToggle", "aria-pressed") === "false");
  await page.click("#outerToggle");
  check("外层开关可恢复", await page.getAttribute("#outerToggle", "aria-pressed") === "true");

  // 9) 导出菜单中的皮肤与披风入口
  await page.click("#exportBtn");
  const menuSkinPromise = page.waitForEvent("download", { timeout: 15000 });
  await page.click('[data-export="skin"]');
  const menuSkin = await menuSkinPromise;
  check("导出菜单可导出皮肤 PNG", menuSkin.suggestedFilename().endsWith("-skin.png"), menuSkin.suggestedFilename());

  await page.click("#exportBtn");
  const menuCapePromise = page.waitForEvent("download", { timeout: 15000 });
  await page.click('[data-export="cape"]');
  const menuCape = await menuCapePromise;
  check("导出菜单可导出披风 PNG", menuCape.suggestedFilename().endsWith("-cape.png"), menuCape.suggestedFilename());

  // 10) 恢复默认披风主页，导出普通姿态透明底 PNG 并保存最终截图
  await page.click('[data-equip="cape"]');
  await page.waitForTimeout(350);
  await page.click('[data-pose="idle"]');
  await page.click('[data-view="hero"]');
  await page.waitForTimeout(700);
  const heroState = await page.evaluate(() => ({
    equip: document.querySelector('#equipControl [aria-pressed="true"]')?.dataset.equip,
    pose: document.querySelector('#poseControl [aria-pressed="true"]')?.dataset.pose,
    view: document.querySelector('.view-btn.is-active')?.dataset.view,
    back: document.querySelector("#specBack").textContent,
  }));
  check("可恢复披风 / 站立 / 45° 默认状态", heroState.equip === "cape" && heroState.pose === "idle" && heroState.view === "hero", JSON.stringify(heroState));

  await page.click("#exportBtn");
  const heroDownloadPromise = page.waitForEvent("download", { timeout: 30000 });
  await page.click('[data-export="render"]');
  const heroDownload = await heroDownloadPromise;
  const heroPath = path.join(EXPORTS, "PlayMoreMC-preview.png");
  await heroDownload.saveAs(heroPath);
  const heroBounds = inspectAlpha(heroPath);
  check(
    "披风姿态透明底角色图完整",
    heroBounds.width === 1200 && heroBounds.height === 1600 && heroBounds.minX > 12 && heroBounds.minY > 12 && heroBounds.maxX < 1187 && heroBounds.maxY < 1587,
    `bbox=${heroBounds.minX},${heroBounds.minY} → ${heroBounds.maxX},${heroBounds.maxY}`,
  );

  await page.mouse.move(1150, 70);
  await page.waitForFunction(() => !document.querySelector("#toast").classList.contains("is-visible"), null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, "01-PlayMoreMC-home.png") });
  console.log("Saved final 01-PlayMoreMC-home.png");

  const unexpectedConsole = consoleErrors.filter((text) => !/Failed to load resource: the server responded with a status of (400|404)/.test(text));
  check("无意外浏览器控制台错误", unexpectedConsole.length === 0, unexpectedConsole.slice(0, 3).join(" | "));
  check("无失败的网络请求", failedRequests.length === 0, failedRequests.slice(0, 3).join(" | "));
} catch (error) {
  console.error("E2E ERROR:", error);
  try {
    await page.screenshot({ path: path.join(SHOTS, "error-state.png") });
  } catch {}
  check("E2E 流程完整执行", false, String(error?.message || error));
} finally {
  await browser.close();
}

const failed = results.filter((result) => !result.passed);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.log("FAILED:", failed.map((item) => item.name).join("; "));
  process.exitCode = 1;
}