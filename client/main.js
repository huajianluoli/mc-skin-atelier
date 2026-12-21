import * as skinview3d from "skinview3d";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const VIEW_ANGLES = {
  front: [0, 0.07, 1],
  back: [0.06, 0.1, -1],
  side: [1, 0.07, 0.04],
  hero: [0.68, 0.13, 0.73],
  elytra: [0, 0.84, -0.54],
};

const state = {
  player: null,
  pose: "idle",
  equipment: "none",
  modelOverride: null,
  outer: true,
  autoRotate: false,
  view: "hero",
  requestId: 0,
  loading: false,
  exporting: false,
  capeSource: null,
  elytraSource: null,
};

const els = {
  searchForm: $("#searchForm"),
  searchBox: $("#searchBox"),
  playerInput: $("#playerInput"),
  searchBtn: $("#searchBtn"),
  quickChips: $$(".quick-chip"),
  errorBanner: $("#errorBanner"),
  errorTitle: $("#errorTitle"),
  errorMessage: $("#errorMessage"),
  errorClose: $("#errorClose"),

  identityCard: $("#identityCard"),
  syncStatus: $("#syncStatus"),
  avatarCanvas: $("#avatarCanvas"),
  playerName: $("#playerName"),
  verifiedBadge: $("#verifiedBadge"),
  uuidText: $("#uuidText"),
  copyUuidBtn: $("#copyUuidBtn"),
  modelBadge: $("#modelBadge"),
  capeBadge: $("#capeBadge"),
  statModel: $("#statModel"),
  statSkinSize: $("#statSkinSize"),
  statSource: $("#statSource"),

  stageName: $("#stageName"),
  autoRotateBtn: $("#autoRotateBtn"),
  exportWrap: $("#exportWrap"),
  exportBtn: $("#exportBtn"),
  exportMenu: $("#exportMenu"),
  exportItems: $$(".export-item"),
  exportSkinSub: $("#exportSkinSub"),
  exportCapeSub: $("#exportCapeSub"),
  exportCapeItem: $("#exportCapeItem"),

  viewerZone: $("#viewerZone"),
  skinCanvas: $("#skinCanvas"),
  viewBtns: $$(".view-btn"),
  emptyState: $("#emptyState"),
  loadingOverlay: $("#loadingOverlay"),
  loadingTitle: $("#loadingTitle"),
  loadingSub: $("#loadingSub"),
  specModel: $("#specModel"),
  specBack: $("#specBack"),
  viewerSignature: $("#viewerSignature"),
  sigName: $("#sigName"),
  emptyTitle: $("#emptyTitle"),
  emptyDesc: $("#emptyDesc"),
  exportRenderItem: $('.export-item[data-export="render"]'),
  poseBtns: $$("#poseControl .seg-btn"),
  equipBtns: $$("#equipControl .seg-btn"),
  modelBtns: $$("#modelControl .seg-btn"),
  outerToggle: $("#outerToggle"),

  assetCount: $("#assetCount"),
  skinCard: $("#skinCard"),
  capeCard: $("#capeCard"),
  skinPreview: $("#skinPreview"),
  skinPreviewEmpty: $("#skinPreviewEmpty"),
  skinModelStamp: $("#skinModelStamp"),
  skinMetaSize: $("#skinMetaSize"),
  skinMetaType: $("#skinMetaType"),
  downloadSkinBtn: $("#downloadSkinBtn"),
  palette: $("#palette"),
  paletteRow: $(".palette-row"),
  capePreview: $("#capePreview"),
  capePreviewEmpty: $("#capePreviewEmpty"),
  capeStamp: $("#capeStamp"),
  capeMetaSize: $("#capeMetaSize"),
  capeMetaType: $("#capeMetaType"),
  downloadCapeBtn: $("#downloadCapeBtn"),
  shortcutCape: $("#shortcutCape"),
  shortcutElytra: $("#shortcutElytra"),

  onlinePill: $("#onlinePill"),
  onlineText: $("#onlineText"),
  toast: $("#toast"),
  toastText: $("#toastText"),
};

let viewer = null;
let baseDistance = 45;
let viewTween = null;
let toastTimer = null;
let resizeRaf = null;

/* ───────────── Small helpers ───────────── */

function humanBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片加载失败"));
    image.src = url;
  });
}

function setSyncStatus(text, synced = false) {
  els.syncStatus.classList.toggle("is-synced", synced);
  els.syncStatus.innerHTML = `<i></i> ${text}`;
}

function showToast(message) {
  els.toastText.textContent = message;
  els.toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove("is-visible"), 2600);
}

function showError(title, message) {
  els.errorTitle.textContent = title;
  els.errorMessage.textContent = message;
  els.errorBanner.hidden = false;
}

function clearError() {
  els.errorBanner.hidden = true;
  els.searchBox.classList.remove("is-invalid");
}

function currentModel() {
  if (!state.player) return "classic";
  return state.modelOverride || state.player.model || "classic";
}

function safeFileName(name) {
  return String(name || "player").replace(/[^A-Za-z0-9_-]/g, "_");
}

/* ───────────── 3D viewer ───────────── */

function initViewer() {
  const rect = els.viewerZone.getBoundingClientRect();
  const width = Math.max(320, Math.floor(rect.width || 700));
  const height = Math.max(360, Math.floor(rect.height || 520));

  viewer = new skinview3d.SkinViewer({
    canvas: els.skinCanvas,
    width,
    height,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    preserveDrawingBuffer: true,
    background: null,
    fov: 42,
    zoom: 0.84,
    enableControls: true,
  });

  viewer.globalLight.intensity = 2.55;
  viewer.cameraLight.intensity = 0.62;
  viewer.controls.enablePan = false;
  viewer.controls.enableDamping = true;
  viewer.controls.dampingFactor = 0.09;
  viewer.controls.rotateSpeed = 0.78;
  viewer.controls.zoomSpeed = 0.72;
  viewer.controls.minDistance = 14;
  viewer.controls.maxDistance = 110;
  viewer.autoRotateSpeed = 0.85;

  viewer.zoom = 0.84;
  viewer.resetCameraPose();
  baseDistance = viewer.camera.position.length();
  setView("hero", { animate: false });

  viewer.controls.addEventListener("start", () => {
    cancelViewTween();
    clearActiveView();
  });

  els.skinCanvas.addEventListener("pointerdown", cancelViewTween);

  const observer = new ResizeObserver(() => {
    window.cancelAnimationFrame(resizeRaf);
    resizeRaf = window.requestAnimationFrame(() => {
      if (!viewer || state.exporting) return;
      const r = els.viewerZone.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      if (w !== viewer.width || h !== viewer.height) {
        viewer.setSize(w, h);
        viewer.render();
      }
    });
  });
  observer.observe(els.viewerZone);
}

function cancelViewTween() {
  if (viewTween !== null) {
    window.cancelAnimationFrame(viewTween);
    viewTween = null;
  }
}

function clearActiveView() {
  for (const btn of els.viewBtns) btn.classList.remove("is-active");
}

function setView(key, { animate = true } = {}) {
  if (!viewer) return;
  const angle = VIEW_ANGLES[key];
  if (!angle) return;

  if (state.autoRotate) setAutoRotate(false, { silent: true });
  state.view = key;
  cancelViewTween();

  if (viewer.animation) viewer.playerWrapper.rotation.y = 0;

  const distanceScale = key === "elytra" ? 1.28 : key === "back" ? 1.02 : 1;
  const destination = viewer.camera.position
    .clone()
    .set(angle[0], angle[1], angle[2])
    .normalize()
    .multiplyScalar(baseDistance * distanceScale);

  viewer.controls.target.set(0, 0, 0);

  for (const btn of els.viewBtns) {
    btn.classList.toggle("is-active", btn.dataset.view === key);
  }

  if (!animate) {
    viewer.camera.position.copy(destination);
    viewer.camera.lookAt(0, 0, 0);
    viewer.controls.update();
    viewer.render();
    return;
  }

  const start = viewer.camera.position.clone();
  const startedAt = performance.now();
  const duration = 420;

  const step = (now) => {
    const t = Math.min(1, (now - startedAt) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    viewer.camera.position.lerpVectors(start, destination, eased);
    viewer.camera.lookAt(0, 0, 0);
    viewer.controls.update();
    if (t < 1) {
      viewTween = window.requestAnimationFrame(step);
    } else {
      viewTween = null;
    }
  };
  viewTween = window.requestAnimationFrame(step);
}

function setAutoRotate(enabled, { silent = false } = {}) {
  if (!viewer) return;
  const next = Boolean(enabled) && Boolean(state.player);
  state.autoRotate = next;
  viewer.autoRotate = next;
  els.autoRotateBtn.setAttribute("aria-pressed", String(next));
  els.autoRotateBtn.classList.toggle("is-spinning", next);
  els.autoRotateBtn.title = next ? "关闭自动旋转" : "开启自动旋转";
  if (next) cancelViewTween();
  if (!silent) showToast(next ? "自动旋转已开启" : "自动旋转已关闭");
}

function buildAnimation(pose) {
  switch (pose) {
    case "walk": {
      const animation = new skinview3d.WalkingAnimation();
      animation.speed = 0.9;
      return animation;
    }
    case "run": {
      const animation = new skinview3d.RunningAnimation();
      animation.speed = 0.92;
      return animation;
    }
    case "fly": {
      const animation = new skinview3d.FlyingAnimation();
      animation.speed = 0.6;
      return animation;
    }
    case "idle":
    default: {
      const animation = new skinview3d.IdleAnimation();
      animation.speed = 1;
      return animation;
    }
  }
}

function applyPose(pose) {
  if (!viewer) return;
  state.pose = pose;
  viewer.playerWrapper.rotation.y = 0;
  const animation = buildAnimation(pose);
  viewer.animation = animation;
  els.viewerZone.classList.toggle("is-flying", pose === "fly");
  if (pose === "fly") {
    // 跳过展开过渡，直接呈现双翼完全展开的滑翔终态
    animation.progress = 4;
    animation.animate(viewer.playerObject, 0);
  }
  syncControls();
  viewer.render();
}

function setModel(model) {
  if (!state.player || !viewer) return;
  if (model !== "slim" && model !== "classic") return;
  state.modelOverride = model === state.player.model ? null : model;
  viewer.playerObject.skin.modelType = model === "slim" ? "slim" : "default";
  syncModelUI();
  syncControls();
  showToast(model === "slim" ? "已切换为 Slim 细臂 · 3px" : "已切换为 Classic 经典 · 4px");
}

function setOuterLayer(visible) {
  if (!state.player || !viewer) return;
  state.outer = Boolean(visible);
  viewer.playerObject.skin.setOuterLayerVisible(state.outer);
  syncControls();
  showToast(state.outer ? "皮肤外层已显示" : "皮肤外层已隐藏");
}

function setEquipment(mode, { autoPose = true, silent = false } = {}) {
  if (!state.player || !viewer) return;
  if (mode === "cape" && !state.capeSource) return;
  if (mode === "elytra" && !state.elytraSource) return;
  if (!["cape", "elytra", "none"].includes(mode)) return;

  state.equipment = mode;
  viewer.playerObject.backEquipment = mode === "none" ? null : mode;

  if (autoPose) {
    if (mode === "elytra") {
      applyPose("fly");
      setView("elytra");
      if (!silent) showToast("鞘翅已展开 · 背面俯视");
    } else if (state.pose === "fly") {
      applyPose("idle");
      if (state.view === "elytra") setView(mode === "cape" ? "back" : "hero");
    }
  } else if (state.pose === "fly" && mode !== "elytra") {
    applyPose("idle");
  }

  syncEquipUI();
  syncControls();
  if (viewer) viewer.render();
}

/* ───────────── Identity & texture UI ───────────── */

function updateAvatar(skinUrl) {
  const canvas = els.avatarCanvas;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;

  loadImage(skinUrl)
    .then((image) => {
      const scale = image.naturalWidth / 64;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 8 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, 8, 8);
      if (image.naturalHeight >= 64) {
        ctx.drawImage(image, 40 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, 8, 8);
      }
    })
    .catch(() => {});
}

function extractPalette(skinUrl) {
  return loadImage(skinUrl)
    .then((image) => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const buckets = new Map();

      for (let i = 0; i < pixels.length; i += 4) {
        const a = pixels[i + 3];
        if (a < 180) continue;
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { r: 0, g: 0, b: 0, n: 0 };
          buckets.set(key, bucket);
        }
        bucket.r += r;
        bucket.g += g;
        bucket.b += b;
        bucket.n += 1;
      }

      const candidates = Array.from(buckets.values())
        .map((bucket) => ({
          r: Math.round(bucket.r / bucket.n),
          g: Math.round(bucket.g / bucket.n),
          b: Math.round(bucket.b / bucket.n),
          n: bucket.n,
        }))
        .sort((a, b) => b.n - a.n);

      const chosen = [];
      for (const candidate of candidates) {
        const tooClose = chosen.some((c) => {
          const dr = c.r - candidate.r;
          const dg = c.g - candidate.g;
          const db = c.b - candidate.b;
          return Math.sqrt(dr * dr + dg * dg + db * db) < 46;
        });
        if (!tooClose) chosen.push(candidate);
        if (chosen.length === 6) break;
      }

      if (!chosen.length) {
        els.palette.classList.add("is-empty");
        return;
      }

      const hex = (n) => n.toString(16).padStart(2, "0");
      els.palette.classList.remove("is-empty");
      els.palette.innerHTML = "";
      for (const color of chosen) {
        const value = `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
        const swatch = document.createElement("i");
        swatch.style.setProperty("--c", value);
        swatch.title = value.toUpperCase();
        els.palette.appendChild(swatch);
      }
    })
    .catch(() => {
      els.palette.classList.add("is-empty");
    });
}

function resetPalette() {
  els.palette.classList.add("is-empty");
}

function syncModelUI() {
  if (!state.player) return;
  const model = currentModel();
  const slim = model === "slim";

  els.modelBadge.textContent = slim ? "Slim · 3px 细臂" : "Classic · 4px 经典";
  els.modelBadge.className = `badge ${slim ? "is-slim" : "is-classic"}`;
  els.statModel.textContent = slim ? "Slim 细臂" : "Classic 经典";
  els.skinModelStamp.textContent = slim ? "SLIM" : "CLASSIC";
  els.specModel.textContent = slim ? "SLIM 3PX" : "CLASSIC 4PX";
}

function syncEquipUI() {
  if (!state.player) return;
  let text = "未检测到披风";
  let cls = "is-nocape";
  if (state.player.cape) {
    text = "披风已装备";
    cls = "is-cape";
  } else if (state.elytraSource) {
    text = "独立鞘翅贴图";
    cls = "is-elytra";
  }
  els.capeBadge.textContent = text;
  els.capeBadge.className = `badge ${cls}`;
  els.specBack.textContent = state.equipment === "none" ? "NONE" : state.equipment.toUpperCase();
  els.sigName.textContent = `@${state.player.username}`;
  els.stageName.textContent = state.player.username;
}

function updateIdentity(data) {
  els.playerName.textContent = data.username;
  els.uuidText.textContent = data.uuid || "该档案未返回 UUID";
  els.copyUuidBtn.disabled = !data.uuid;
  els.verifiedBadge.hidden = !data.uuid;
  els.verifiedBadge.title = `来源：${data.sourceLabel}`;
  els.statSkinSize.textContent = `${data.skin.width} × ${data.skin.height} px`;
  els.statSource.textContent = data.sourceLabel;
  els.statSource.title = data.sourceLabel;
  els.searchBox.classList.remove("is-invalid");

  for (const chip of els.quickChips) {
    chip.classList.toggle("is-current", chip.dataset.name.toLowerCase() === data.username.toLowerCase());
  }

  setSyncStatus("档案已同步", true);
  updateAvatar(data.skin.url);
  syncModelUI();
  syncEquipUI();
  els.viewerSignature.hidden = false;
}

function updateTextures(data) {
  const skinReady = Boolean(data.skin?.url);
  if (skinReady) {
    els.skinPreview.src = data.skin.url;
    els.skinPreview.hidden = false;
    els.skinPreviewEmpty.hidden = true;
    els.skinModelStamp.hidden = false;
    els.skinMetaSize.textContent = `${data.skin.width} × ${data.skin.height} px`;
    els.skinMetaType.textContent = data.skin.hd > 1 ? `HD ×${data.skin.hd} · PNG` : "PNG · RGBA";
    els.downloadSkinBtn.disabled = false;
    els.exportSkinSub.textContent = `原版 ${data.skin.width} × ${data.skin.height} 贴图`;
  } else {
    els.skinPreview.hidden = true;
    els.skinPreview.removeAttribute("src");
    els.skinPreviewEmpty.hidden = false;
    els.skinModelStamp.hidden = true;
    els.skinMetaSize.textContent = "—";
    els.skinMetaType.textContent = "PNG · RGBA";
    els.downloadSkinBtn.disabled = true;
    els.exportSkinSub.textContent = "暂无皮肤贴图";
  }

  const capeInfo = data.cape;
  const elytraInfo = data.elytraTexture;
  const backInfo = capeInfo || elytraInfo;
  const backUrl = capeInfo?.url || elytraInfo?.url || null;
  state.capeSource = capeInfo?.url || null;
  state.elytraSource = backUrl;

  if (backUrl && backInfo) {
    els.capePreview.src = backUrl;
    els.capePreview.hidden = false;
    els.capePreviewEmpty.hidden = true;
    els.capeStamp.hidden = false;
    els.capeStamp.textContent = capeInfo ? "CAPE" : "ELYTRA";
    els.capeStamp.classList.toggle("stamp-orange", Boolean(capeInfo));
    els.capeMetaSize.textContent = `${backInfo.width} × ${backInfo.height} px · ${humanBytes(backInfo.bytes)}`;
    els.capeMetaType.textContent = elytraInfo ? "PNG · 含独立鞘翅" : "PNG · 披风/鞘翅共用";
    els.downloadCapeBtn.disabled = false;
    els.shortcutCape.disabled = !capeInfo;
    els.shortcutElytra.disabled = !backUrl;
    els.exportCapeItem.classList.remove("is-disabled");
    els.exportCapeSub.textContent = `${capeInfo ? "披风" : "鞘翅"}贴图 · ${backInfo.width} × ${backInfo.height} px`;
  } else {
    els.capePreview.hidden = true;
    els.capePreview.removeAttribute("src");
    els.capePreviewEmpty.hidden = false;
    els.capeStamp.hidden = true;
    els.capeMetaSize.textContent = "未检测到披风";
    els.capeMetaType.textContent = "PNG · RGBA";
    els.downloadCapeBtn.disabled = true;
    els.shortcutCape.disabled = true;
    els.shortcutElytra.disabled = true;
    els.exportCapeItem.classList.add("is-disabled");
    els.exportCapeSub.textContent = "该玩家未装备披风";
  }

  if (!viewer) {
    els.exportRenderItem.classList.add("is-disabled");
  }
  els.assetCount.textContent = `${(skinReady ? 1 : 0) + (backUrl ? 1 : 0)} / 2`;
}

function syncControls() {
  const ready = Boolean(state.player);
  const interactive = ready && Boolean(viewer);
  const current = currentModel();

  for (const btn of els.viewBtns) {
    btn.disabled = !ready || !viewer;
  }

  for (const btn of els.poseBtns) {
    const active = btn.dataset.pose === state.pose;
    btn.disabled = !interactive;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  for (const btn of els.equipBtns) {
    const mode = btn.dataset.equip;
    const disabled = !interactive || (mode === "cape" && !state.capeSource) || (mode === "elytra" && !state.elytraSource);
    btn.disabled = disabled;
    const active = ready && mode === state.equipment;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  for (const btn of els.modelBtns) {
    const active = ready && btn.dataset.model === current;
    btn.disabled = !interactive;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  els.outerToggle.classList.toggle("is-on", state.outer);
  els.outerToggle.setAttribute("aria-pressed", String(state.outer));
  els.outerToggle.disabled = !interactive;

  els.autoRotateBtn.setAttribute("aria-pressed", String(state.autoRotate));
  els.autoRotateBtn.classList.toggle("is-spinning", state.autoRotate);
  els.autoRotateBtn.disabled = !interactive;

  if (!state.exporting) {
    els.exportBtn.disabled = !ready || state.loading;
  }
  els.exportRenderItem.classList.toggle("is-disabled", !ready || !viewer);
  els.downloadSkinBtn.disabled = !ready || !state.player?.skin?.url;
  els.downloadCapeBtn.disabled = !ready || !(state.capeSource || state.elytraSource);
  els.shortcutCape.disabled = !interactive || !state.capeSource;
  els.shortcutElytra.disabled = !interactive || !(state.capeSource || state.elytraSource);
  els.exportCapeItem.classList.toggle("is-disabled", !ready || !(state.capeSource || state.elytraSource));
  els.copyUuidBtn.disabled = !ready || !state.player?.uuid;
}

/* ───────────── Loading a player ───────────── */

function setLoading(loading, { title, sub } = {}) {
  state.loading = loading;
  els.loadingOverlay.hidden = !loading;
  els.searchForm.classList.toggle("search-form-loading", loading);
  els.searchBtn.disabled = loading;
  els.searchForm.setAttribute("aria-busy", String(loading));
  if (title) els.loadingTitle.textContent = title;
  if (sub) els.loadingSub.textContent = sub;
  if (loading) {
    setSyncStatus("同步中…", false);
    els.exportBtn.disabled = true;
  } else {
    els.exportBtn.disabled = !state.player || state.exporting;
  }
}

async function renderPlayer(data, requestId) {
  if (viewer) {
    const viewerModel = data.model === "slim" ? "slim" : "default";
    const backSource = data.elytraTexture?.url || data.cape?.url || null;

    els.loadingTitle.textContent = "正在装载皮肤与披风";
    els.loadingSub.textContent = "拼合贴图、材质与 3D 模型…";

    const skinPromise = viewer.loadSkin(data.skin.url, { model: viewerModel });
    const capePromise = backSource
      ? viewer.loadCape(backSource, { backEquipment: "cape" })
      : Promise.resolve(viewer.loadCape(null));
    await Promise.all([skinPromise, capePromise]);
    if (requestId !== state.requestId) return;
  }

  state.player = data;
  state.pose = "idle";
  state.equipment = data.cape ? "cape" : data.elytraTexture ? "elytra" : "none";
  state.modelOverride = null;
  state.outer = true;
  state.autoRotate = false;
  state.view = "hero";

  // 先更新贴图状态（capeSource / elytraSource），再刷新徽章与模型标签
  updateTextures(data);
  updateIdentity(data);
  extractPalette(data.skin.url);

  if (viewer) {
    viewer.autoRotate = false;
    viewer.playerObject.skin.visible = true;
    viewer.playerObject.skin.setOuterLayerVisible(true);
    viewer.playerObject.backEquipment = state.equipment === "none" ? null : state.equipment;
    viewer.playerWrapper.rotation.y = 0;

    applyPose("idle");
    els.emptyState.hidden = true;
    syncControls();
    setView("hero", { animate: false });
  } else {
    els.emptyState.hidden = false;
    syncControls();
  }
}

async function searchPlayer(rawName, { silent = false, initial = false } = {}) {
  const name = String(rawName ?? "").trim();
  if (state.loading) return;

  clearError();
  els.searchBox.classList.remove("is-invalid");

  if (!USERNAME_RE.test(name)) {
    els.searchBox.classList.add("is-invalid");
    els.playerInput.focus();
    showError("玩家名格式不太对", "请输入 3–16 位字母、数字或下划线，例如 PlayMoreMC。");
    return;
  }

  const requestId = ++state.requestId;
  setLoading(true, {
    title: "正在读取玩家档案",
    sub: `连接档案服务器 · @${name}`,
  });

  try {
    const response = await fetch(`/api/player/${encodeURIComponent(name)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok || !payload?.ok) {
      const error = new Error(payload?.error?.message || `查询失败（HTTP ${response.status}）`);
      error.code = payload?.error?.code || "REQUEST_FAILED";
      throw error;
    }
    if (requestId !== state.requestId) return;

    await renderPlayer(payload.data, requestId);
    if (requestId !== state.requestId) return;

    els.playerInput.value = payload.data.username;
    const url = new URL(window.location.href);
    url.searchParams.set("player", payload.data.username);
    window.history.replaceState(null, "", url);

    if (!silent) showToast(`已载入 ${payload.data.username} 的公开档案`);
    if (initial) document.title = `${payload.data.username} · 方块衣橱`;
    else document.title = `${payload.data.username} · 方块衣橱`;
  } catch (error) {
    if (requestId !== state.requestId) return;
    const code = error?.code;
    const title = code === "PLAYER_NOT_FOUND" ? "没有找到这位玩家" : "查询没有成功";
    const prefix = code === "PLAYER_NOT_FOUND" ? "" : "暂时没能拿到档案：";
    showError(title, `${prefix}${error?.message || "网络开小差了，请稍后再试"}`);
    if (state.player) {
      setSyncStatus("保留上次档案", true);
      syncControls();
    } else {
      setSyncStatus("等待查询", false);
      els.emptyState.hidden = false;
    }
  } finally {
    if (requestId === state.requestId) {
      setLoading(false);
      if (state.player) syncControls();
    }
  }
}

/* ───────────── Exports & downloads ───────────── */

function closeExportMenu() {
  els.exportMenu.hidden = true;
  els.exportBtn.setAttribute("aria-expanded", "false");
}

function toggleExportMenu() {
  if (els.exportBtn.disabled) return;
  const opening = els.exportMenu.hidden;
  els.exportMenu.hidden = !opening;
  els.exportBtn.setAttribute("aria-expanded", String(opening));
  if (opening) {
    const first = $(".export-item:not(.is-disabled)", els.exportMenu);
    if (first) first.focus({ preventScroll: true });
  }
}

function triggerDownload(url, filename) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function downloadTexture(kind) {
  if (!state.player) return;
  const base = safeFileName(state.player.username);
  if (kind === "skin") {
    triggerDownload(state.player.skin.url, `${base}-skin.png`);
    showToast(`已开始下载 ${base}-skin.png`);
    return;
  }
  const backUrl = state.capeSource || state.elytraSource;
  if (!backUrl) {
    showToast("该玩家没有可下载的披风贴图");
    return;
  }
  const suffix = state.capeSource ? "cape" : "elytra";
  triggerDownload(backUrl, `${base}-${suffix}.png`);
  showToast(`已开始下载 ${base}-${suffix}.png`);
}

function setExportBusy(busy) {
  state.exporting = busy;
  const label = els.exportBtn.querySelector("span");
  if (label) label.textContent = busy ? "生成中…" : "导出 PNG";
  els.exportBtn.disabled = busy || state.loading || !state.player;
}

async function exportRender() {
  if (!viewer || !state.player || state.exporting) return;
  closeExportMenu();
  setExportBusy(true);

  const prev = {
    width: viewer.width,
    height: viewer.height,
    pixelRatio: viewer.pixelRatio,
    zoom: viewer.zoom,
    paused: viewer.renderPaused,
    autoRotate: viewer.autoRotate,
  };

  try {
    viewer.renderPaused = true;
    viewer.autoRotate = false;
    viewer.background = null;
    viewer.pixelRatio = 1;
    viewer.zoom = state.pose === "fly" ? 0.42 : 0.84;
    viewer.setSize(1200, 1600);
    viewer.camera.aspect = 1200 / 1600;
    viewer.camera.updateProjectionMatrix();
    viewer.renderer.setClearColor(0x000000, 0);
    viewer.render();

    const blob = await new Promise((resolve) => viewer.canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("浏览器未能生成图片");
    if (blob.size < 1000) throw new Error("导出的图片为空，请重试");

    const base = safeFileName(state.player.username);
    const suffix = state.pose === "fly" && state.equipment === "elytra" ? "elytra" : state.view;
    const filename = `${base}-${suffix}-preview.png`;
    triggerDownload(URL.createObjectURL(blob), filename);
    window.setTimeout(() => URL.revokeObjectURL(blob), 5000);
    showToast(`已导出透明底角色图 · 1200 × 1600`);
  } catch (error) {
    showToast(`导出失败：${error?.message || "请稍后再试"}`);
  } finally {
    viewer.autoRotate = prev.autoRotate;
    viewer.pixelRatio = prev.pixelRatio;
    viewer.zoom = prev.zoom;
    viewer.setSize(prev.width, prev.height);
    viewer.renderer.setClearColor(0x000000, 0);
    viewer.render();
    viewer.renderPaused = prev.paused;
    setExportBusy(false);
  }
}

function handleExport(kind) {
  if (kind === "render") {
    exportRender();
  } else {
    closeExportMenu();
    downloadTexture(kind);
  }
}

/* ───────────── Misc interactions ───────────── */

async function copyUuid() {
  const uuid = state.player?.uuid;
  if (!uuid) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(uuid);
    } else {
      throw new Error("clipboard unavailable");
    }
  } catch {
    const area = document.createElement("textarea");
    area.value = uuid;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
    } catch {
      // ignore
    }
    area.remove();
  }
  showToast("UUID 已复制到剪贴板");
}

function flashCard(card) {
  card.classList.remove("is-flash");
  void card.offsetWidth;
  card.classList.add("is-flash");
}

async function checkOnline() {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok || !payload?.ok) throw new Error("offline");
    els.onlinePill.classList.remove("is-offline");
    els.onlineText.textContent = "本地服务在线";
  } catch {
    els.onlinePill.classList.add("is-offline");
    els.onlineText.textContent = "本地服务离线";
  }
}

function bindEvents() {
  els.searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    searchPlayer(els.playerInput.value);
  });

  els.playerInput.addEventListener("input", () => {
    els.searchBox.classList.remove("is-invalid");
    if (!els.errorBanner.hidden && els.errorMessage.textContent.includes("3–16")) {
      els.errorBanner.hidden = true;
    }
  });

  els.errorClose.addEventListener("click", clearError);

  for (const chip of els.quickChips) {
    chip.addEventListener("click", () => {
      els.playerInput.value = chip.dataset.name;
      searchPlayer(chip.dataset.name);
      els.playerInput.blur();
    });
  }

  els.copyUuidBtn.addEventListener("click", copyUuid);

  els.autoRotateBtn.addEventListener("click", () => setAutoRotate(!state.autoRotate));

  els.exportBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleExportMenu();
  });

  els.exportMenu.addEventListener("click", (event) => {
    const item = event.target.closest(".export-item");
    if (!item || item.classList.contains("is-disabled")) return;
    handleExport(item.dataset.export);
  });

  document.addEventListener("click", (event) => {
    if (!els.exportWrap.contains(event.target)) closeExportMenu();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeExportMenu();
      clearError();
    }
  });

  for (const btn of els.viewBtns) {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  }

  for (const btn of els.poseBtns) {
    btn.addEventListener("click", () => {
      if (!state.player) return;
      const pose = btn.dataset.pose;
      if (pose === "fly") {
        if (state.equipment !== "elytra" && state.elytraSource) {
          state.equipment = "elytra";
          viewer.playerObject.backEquipment = "elytra";
        }
        applyPose("fly");
        if (state.equipment === "elytra") {
          setView("elytra");
          showToast("鞘翅展开 · 滑翔姿态");
        } else {
          showToast("已切换为飞行姿态");
        }
        syncEquipUI();
        syncControls();
      } else {
        applyPose(pose);
        if (state.view === "elytra") setView("hero");
      }
    });
  }

  for (const btn of els.equipBtns) {
    btn.addEventListener("click", () => setEquipment(btn.dataset.equip));
  }

  for (const btn of els.modelBtns) {
    btn.addEventListener("click", () => setModel(btn.dataset.model));
  }

  els.outerToggle.addEventListener("click", () => setOuterLayer(!state.outer));

  els.downloadSkinBtn.addEventListener("click", () => downloadTexture("skin"));
  els.downloadCapeBtn.addEventListener("click", () => downloadTexture("cape"));

  els.shortcutCape.addEventListener("click", () => {
    if (!state.player || !state.capeSource) return;
    setEquipment("cape", { autoPose: false, silent: true });
    setView("back");
    flashCard(els.capeCard);
    showToast("已切换到背面查看披风");
  });

  els.shortcutElytra.addEventListener("click", () => {
    if (!state.player || !state.elytraSource) return;
    setEquipment("elytra", { silent: true });
    flashCard(els.capeCard);
    showToast("鞘翅已展开 · 背面俯视");
  });
}

/* ───────────── Boot ───────────── */

function boot() {
  try {
    initViewer();
  } catch (error) {
    console.error("WebGL init failed:", error);
    els.emptyTitle.textContent = "3D 预览暂时不可用";
    els.emptyDesc.innerHTML = "当前浏览器没有启用 WebGL。<br>档案与贴图仍可查询，请开启硬件加速或更换浏览器查看 3D 模型。";
    showError("3D 预览初始化失败", "当前浏览器未启用 WebGL，请更换现代浏览器或开启硬件加速后重试。");
  }

  els.viewerSignature.hidden = true;
  resetPalette();
  syncControls();
  bindEvents();
  checkOnline();

  const params = new URLSearchParams(window.location.search);
  const initialName = params.get("player") || "PlayMoreMC";
  els.playerInput.value = initialName;
  searchPlayer(initialName, { silent: true, initial: true });
}

boot();