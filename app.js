/* ==========================================================================
   云上六职 · 六安职业技术学院 360° 全景漫游
   --------------------------------------------------------------------------
   数据结构：assets/scenes.json
   全景画幅：等距柱状投影（equirectangular），经 gongj/process-assets.py 生成
   角标约定：h 为水平角（向右为正），v 为俯仰角（向上为正），单位均为度
   ========================================================================== */

import * as THREE from "./vendor/three.module.js";

const $ = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrapDeg = (deg) => {
  let value = (deg + 180) % 360;
  if (value < 0) value += 360;
  return value - 180;
};
const shortestDelta = (from, to) => ((to - from + 540) % 360) - 180;
const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const CHAPTERS = ["启程", "初见", "栖居", "烟火", "跃动", "澄明", "归桥"];
const CARDINALS = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];
const COMPASS_NAMES = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const AUTO_SPEED = 1.65; // deg / second
const MAX_V = 62;
const MIN_FOV = 40;
const MAX_FOV = 100;
const FLIGHT = {
  domeRadius: 34,
  limitXZ: 8.4,
  limitUp: 2.6,
  limitDown: 3.3,
  speed: 4.4, // scene units per second at normal key pressure
  liftSpeed: 2.8,
  boost: 1.8,
  response: 7.5,
  bank: 0.04, // subtle roll while strafing, radians
};
const FLIGHT_CODES = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE"]);
const SHIFT_CODES = new Set(["ShiftLeft", "ShiftRight"]);

const PANO_VERTEX_SHADER = [
  "varying vec3 vWorldPosition;",
  "void main() {",
  "  vec4 worldPosition = modelMatrix * vec4( position, 1.0 );",
  "  vWorldPosition = worldPosition.xyz;",
  "  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );",
  "}",
].join("\n");

// Equirectangular dome that is sampled by world direction. Unlike a fixed
// scene.background, this lets the camera translate inside the sphere and gives
// the keyboard flight a real sense of gliding above the campus.
const PANO_FRAGMENT_SHADER = [
  "#include <common>",
  "uniform sampler2D uMap;",
  "varying vec3 vWorldPosition;",
  "void main() {",
  "  vec3 direction = normalize( vWorldPosition - cameraPosition );",
  "  vec2 sampleUv = equirectUv( direction );",
  // Analytic UV gradients avoid the mip-level spike at the equirectangular
  // ±π seam, which would otherwise show as a thin vertical streak on a sphere.
  "  float lonDen = max( direction.x * direction.x + direction.z * direction.z, 0.00001 );",
  "  float latDen = sqrt( max( 1.0 - direction.y * direction.y, 0.00001 ) );",
  "  vec3 dDirX = dFdx( direction );",
  "  vec3 dDirY = dFdy( direction );",
  "  vec2 duvDx = vec2( ( direction.x * dDirX.z - direction.z * dDirX.x ) / lonDen * RECIPROCAL_PI2, dDirX.y / latDen * RECIPROCAL_PI );",
  "  vec2 duvDy = vec2( ( direction.x * dDirY.z - direction.z * dDirY.x ) / lonDen * RECIPROCAL_PI2, dDirY.y / latDen * RECIPROCAL_PI );",
  "  gl_FragColor = textureGrad( uMap, sampleUv, duvDx, duvDy );",
  "#include <tonemapping_fragment>",
  "#include <colorspace_fragment>",
  "}",
].join("\n");

const dom = {
  body: document.body,
  fallback: $("fallback"),
  stage: $("stage"),
  hotLayer: $("hotspots"),
  veil: $("veil"),
  veilBg: $("veil-bg"),
  veilTitle: $("veil-title"),
  spot: $("spot"),
  spotGhost: $("spot-ghost"),
  spotCurrent: $("spot-current"),
  spotTotal: $("spot-total"),
  spotChapter: $("spot-chapter"),
  spotEn: $("spot-en"),
  spotTitle: $("spot-title"),
  spotPlace: $("spot-place"),
  spotDesc: $("spot-desc"),
  spotTags: $("spot-tags"),
  nextBtn: $("next-btn"),
  nextKicker: $("next-kicker"),
  nextTitle: $("next-title"),
  resetViewBtn: $("reset-view-btn"),
  compass: $("compass"),
  compassDial: $("compass-dial"),
  bearing: $("bearing"),
  autoBtn: $("auto-btn"),
  resetToolBtn: $("reset-tool-btn"),
  fullscreenBtn: $("fullscreen-btn"),
  prevBtn: $("prev-btn"),
  nextDockBtn: $("next-dock-btn"),
  dockList: $("dock-list"),
  brandBtn: $("brand-btn"),
  aboutBtn: $("about-btn"),
  aboutDialog: $("about-dialog"),
  aboutClose: $("about-close"),
  intro: $("intro"),
  enterBtn: $("enter-btn"),
  enterLabel: $("enter-label"),
  introHint: $("intro-hint"),
  introError: $("intro-error"),
  introProgress: $("intro-progress"),
  introProgressBar: $("intro-progressbar"),
  toast: $("toast"),
  flightHud: $("flight-hud"),
  flightState: $("flight-state"),
};

const params = new URLSearchParams(window.location.search);
const forcedFallback = params.get("fallback") === "1";
const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const qualityPref = params.get("quality");
const useHighQuality =
  qualityPref === "high" ? true : qualityPref === "low" ? false : window.innerWidth >= 1024 && !uaMobile;

const state = {
  data: null,
  scenes: [],
  bySlug: new Map(),
  current: null,
  index: 0,
  h: 0,
  v: 0,
  fov: 72,
  targetH: 0,
  targetV: 0,
  targetFov: 72,
  auto: false,
  dragging: false,
  transitioning: false,
  queuedSlug: null,
  entered: false,
  skipIntro: false,
  ready: false,
  fallback: false,
  modalOpen: false,
  viewport: { w: window.innerWidth, h: window.innerHeight },
  hotspots: [],
  lastBearing: NaN,
  lastHotspotVisible: false,
  flight: {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    roll: 0,
    keys: new Set(),
    active: false,
  },
};

let renderer = null;
let scene3d = null;
let camera = null;
let panoDome = null;
let panoMaterial = null;
let activeTexture = null;
let animationLoopRunning = false;
let lastFrameTime = 0;
let textureLoader = null;
let autoPrefetchTimer = 0;
let toastTimer = 0;
let lastFrameH = NaN;
let lastFrameV = NaN;
let lastFrameFov = NaN;
let lastFrameX = NaN;
let lastFrameY = NaN;
let lastFrameZ = NaN;
let lastFrameRoll = NaN;
let lastFlightHudKey = "";
let initStartTime = performance.now();

const textureCache = new Map(); // slug -> { texture, promise }
let resizeRaf = 0;

/* ---------------------------------- boot -------------------------------- */

init();

async function init() {
  try {
    const response = await fetch("assets/scenes.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`scenes.json HTTP ${response.status}`);
    const payload = await response.json();
    if (!payload || !Array.isArray(payload.route) || !payload.route.length) {
      throw new Error("场景数据为空");
    }
    state.data = payload;
    state.scenes = payload.route;
    payload.route.forEach((item, index) => {
      item._index = index;
      state.bySlug.set(item.slug, item);
    });
  } catch (error) {
    console.error("[云上六职] 场景数据载入失败", error);
    showFatal("场景数据载入失败。请通过本地服务器打开本站，并确认 assets/scenes.json 存在。");
    return;
  }

  const requestedSlug = resolveRequestedScene();
  state.skipIntro = requestedSlug !== null || params.get("intro") === "0";
  const initial = state.bySlug.get(requestedSlug) || state.scenes[0];
  state.current = initial;
  state.index = initial._index;

  setupDock();
  setupCompassTicks();
  bindUi();
  updateViewport();
  initEngine();
  startRenderLoop();

  updateProgress(11);
  let texture = null;
  if (!state.fallback) {
    try {
      texture = await getTexture(initial, {
        onProgress: (event) => updateLoadProgress(event),
      });
    } catch (error) {
      console.error("[云上六职] 首屏全景载入失败", error);
      enableFallbackMode("全景影像载入失败，已切换为静态预览模式。", true);
      texture = null;
    }
  }

  if (!state.bySlug.has(initial.slug)) return;

  applyScene(initial, texture, { first: true });
  state.ready = true;
  updateProgress(100);
  dom.body.classList.remove("is-loading");

  if (state.fallback) {
    dom.autoBtn.disabled = true;
    dom.autoBtn.title = "静态预览模式不支持自动环视";
    dom.enterLabel.textContent = "进入静态预览";
    showIntroNotice(
      forcedFallback
        ? "当前为静态预览模式（URL 指定）。去除 fallback=1 可体验 WebGL 全景。"
        : "当前设备暂不支持 WebGL，已切换为静态预览。建议使用新版 Chrome、Edge 或 Safari 浏览器。"
    );
  } else {
    dom.enterBtn.disabled = false;
    dom.enterLabel.textContent = state.skipIntro ? "进入全景" : "从南大门出发";
  }

  if (state.skipIntro) {
    dom.enterBtn.disabled = true;
    enterExperience(true);
  } else {
    dom.enterBtn.disabled = false;
    window.setTimeout(() => {
      if (document.activeElement === document.body) dom.enterBtn.focus({ preventScroll: true });
    }, 120);
  }
}

function resolveRequestedScene() {
  const querySlug = params.get("scene");
  if (querySlug && state.bySlug.has(querySlug)) return querySlug;
  const hash = window.location.hash.replace(/^#/, "");
  const hashSlug = hash.startsWith("scene=") ? hash.slice(6) : hash;
  if (hashSlug && state.bySlug.has(hashSlug)) return hashSlug;
  return null;
}

/* --------------------------------- engine -------------------------------- */

function initEngine() {
  if (forcedFallback) {
    enableFallbackMode("当前为静态预览模式（URL 指定）。", false);
    return;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "360 度全景画面，可拖动环视");
    canvas.setAttribute("role", "img");
    canvas.tabIndex = -1;
    const gl =
      canvas.getContext("webgl2", {
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      }) ||
      canvas.getContext("webgl", {
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    if (!gl) throw new Error("WebGL context unavailable");

    renderer = new THREE.WebGLRenderer({
      canvas,
      context: gl,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x071411, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, uaMobile ? 1.75 : 2));
    renderer.setSize(state.viewport.w, state.viewport.h, false);
    canvas.style.touchAction = "none";
    canvas.style.userSelect = "none";
    dom.stage.insertBefore(canvas, dom.stage.firstChild);

    scene3d = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(72, state.viewport.w / state.viewport.h, 0.1, 1200);
    camera.rotation.order = "YXZ";
    scene3d.add(camera);
    textureLoader = new THREE.TextureLoader();
    setupPanoDome();

    dom.canvas = canvas;
    bindCanvas(canvas);
    canvas.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        if (!state.fallback) {
          enableFallbackMode("图形上下文已中断，已切换为静态预览。刷新页面可重新开启 WebGL 全景。", false);
          showToast("已切换为静态预览，刷新页面可重试全景模式");
        }
      },
      false
    );
  } catch (error) {
    console.warn("[云上六职] WebGL 初始化失败，切换静态预览", error);
    enableFallbackMode("当前设备暂不支持 WebGL，已切换为静态预览。", true);
  }
}

function setupPanoDome() {
  panoMaterial = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: null } },
    vertexShader: PANO_VERTEX_SHADER,
    fragmentShader: PANO_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
  });
  panoDome = new THREE.Mesh(new THREE.SphereGeometry(FLIGHT.domeRadius, 96, 48), panoMaterial);
  panoDome.frustumCulled = false;
  panoDome.renderOrder = -100;
  scene3d.add(panoDome);
}

function enableFallbackMode(message, announceOnIntro) {
  state.fallback = true;
  renderer = null;
  scene3d = null;
  camera = null;
  panoDome = null;
  panoMaterial = null;
  activeTexture = null;
  clearFlight(true);
  resetFlightPosition(true);
  if (dom.introHint) dom.introHint.textContent = "静态影像模式 · 使用站点切换预览";
  dom.body.classList.add("no-webgl");
  if (dom.canvas) dom.canvas.style.display = "none";
  dom.hotLayer.replaceChildren();
  state.hotspots = [];
  dom.autoBtn.disabled = true;
  dom.autoBtn.setAttribute("aria-pressed", "false");
  dom.autoBtn.classList.remove("is-on");
  state.auto = false;
  if (announceOnIntro) {
    showIntroNotice(message);
  } else {
    showToast(message);
  }
}

function bindCanvas(canvas) {
  const pointers = new Map();
  let primary = null;
  let lastX = 0;
  let lastY = 0;
  let lastTime = 0;
  let velocityH = 0;
  let velocityV = 0;
  let pinchDistance = 0;
  let pinchFov = 72;

  const distanceBetween = () => {
    const pts = [...pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const beginSingle = (event) => {
    primary = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    lastTime = performance.now();
    velocityH = 0;
    velocityV = 0;
    state.dragging = true;
    state.targetH = state.h;
    state.targetV = state.v;
    dom.body.classList.add("is-dragging");
  };

  const stopDragging = () => {
    if (!state.dragging) return;
    state.dragging = false;
    dom.body.classList.remove("is-dragging");
    if (state.auto) {
      state.targetH = state.h;
      state.targetV = state.v;
      return;
    }
    const glide = clamp((performance.now() - lastTime) / 1000, 0, 0.12);
    if (glide > 0.012) {
      state.targetH = wrapDeg(state.h + clamp(velocityH, -160, 160) * 0.15);
      state.targetV = clamp(state.v + clamp(velocityV, -110, 110) * 0.11, -MAX_V, MAX_V);
    }
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (state.transitioning) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (_) {
      /* pointer capture is best-effort */
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      beginSingle(event);
    } else if (pointers.size === 2) {
      state.dragging = false;
      dom.body.classList.remove("is-dragging");
      pinchDistance = distanceBetween();
      pinchFov = state.targetFov;
    }
    if (state.auto) setAuto(false);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId) || state.transitioning) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size >= 2) {
      const distance = distanceBetween();
      if (pinchDistance > 0 && distance > 0) {
        state.targetFov = clamp((pinchFov * pinchDistance) / distance, MIN_FOV, MAX_FOV);
      }
      return;
    }

    if (event.pointerId !== primary || !state.dragging) return;
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastTime) / 1000);
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    if (dx === 0 && dy === 0) return;

    const degPerPx = (state.fov / Math.max(360, state.viewport.h)) * 1.32;
    const deltaH = -dx * degPerPx;
    const deltaV = dy * degPerPx;
    state.h = wrapDeg(state.h + deltaH);
    state.v = clamp(state.v + deltaV, -MAX_V, MAX_V);
    state.targetH = state.h;
    state.targetV = state.v;
    velocityH = velocityH * 0.55 + (deltaH / dt) * 0.45;
    velocityV = velocityV * 0.55 + (deltaV / dt) * 0.45;
    lastX = event.clientX;
    lastY = event.clientY;
    lastTime = now;
  });

  const finishPointer = (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    try {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    } catch (_) {
      /* noop */
    }
    if (primary === event.pointerId) {
      if (pointers.size === 0) {
        stopDragging();
        primary = null;
      } else {
        const [id, point] = pointers.entries().next().value;
        primary = id;
        lastX = point.x;
        lastY = point.y;
        lastTime = performance.now();
        velocityH = 0;
        velocityV = 0;
        // Lift one finger after a pinch: keep the view steady and require a
        // fresh gesture before single-finger dragging resumes.
        if (state.dragging) {
          state.dragging = false;
          dom.body.classList.remove("is-dragging");
        }
      }
    }
    if (pointers.size === 0) {
      pinchDistance = 0;
      state.targetFov = clamp(state.targetFov, MIN_FOV, MAX_FOV);
    }
  };

  canvas.addEventListener("pointerup", finishPointer);
  canvas.addEventListener("pointercancel", finishPointer);
  canvas.addEventListener("lostpointercapture", (event) => {
    if (pointers.has(event.pointerId)) finishPointer(event);
  });
  window.addEventListener("blur", () => {
    pointers.clear();
    state.dragging = false;
    dom.body.classList.remove("is-dragging");
    state.targetH = state.h;
    state.targetV = state.v;
  });

  canvas.addEventListener(
    "wheel",
    (event) => {
      if (state.transitioning) return;
      event.preventDefault();
      if (state.auto) setAuto(false);
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 28;
      if (event.deltaMode === 2) delta *= 320;
      delta = clamp(delta, -260, 260);
      const factor = Math.exp(delta * 0.00115);
      state.targetFov = clamp(state.targetFov * factor, MIN_FOV, MAX_FOV);
    },
    { passive: false }
  );
}

/* ------------------------------- scene change ---------------------------- */

async function goTo(slug, options = {}) {
  const target = state.bySlug.get(slug);
  if (!target || !state.ready) return;

  if (state.transitioning) {
    state.queuedSlug = slug;
    return;
  }

  if (target.slug === state.current.slug && !options.force) {
    resetView();
    return;
  }

  if (options.fromIntro) {
    // used only during the initial boot sequence
  }

  state.transitioning = true;
  state.queuedSlug = null;
  clearFlight(true);
  if (state.auto) setAuto(false);

  const instant = Boolean(options.instant);
  if (!instant) {
    showVeil(target);
    await wait(reducedMotion ? 30 : 440);
  }

  let texture = null;
  if (!state.fallback) {
    try {
      texture = await getTexture(target);
    } catch (error) {
      console.error("[云上六职] 目标场景载入失败", error);
      hideVeil();
      state.transitioning = false;
      showToast(`「${target.short}」影像载入失败，请稍后重试`);
      return;
    }
  }

  applyScene(target, texture);
  if (!instant) await wait(160);
  hideVeil();
  state.transitioning = false;
  if (state.entered) {
    // The veil was up while applyScene() ran, so refresh the projected labels now.
    updateHotspots(true);
    schedulePrefetch();
  }

  if (state.queuedSlug) {
    const queued = state.queuedSlug;
    state.queuedSlug = null;
    if (queued !== state.current.slug) {
      window.setTimeout(() => goTo(queued), 30);
    }
  }
}

function applyScene(scene, texture, options = {}) {
  state.current = scene;
  state.index = scene._index;
  state.h = state.targetH = scene.initial.h;
  state.v = state.targetV = scene.initial.v;
  state.fov = state.targetFov = initialFovFor(scene);
  resetFlightPosition(true);
  lastFrameH = NaN;
  lastFrameV = NaN;
  lastFrameFov = NaN;
  state.lastBearing = NaN;

  // The fallback is a static frame, so use the curated opening crop rather than
  // the raw equirectangular master (which would show a squashed 360° strip).
  dom.fallback.style.backgroundImage = `url("${scene.assets.thumb}")`;
  if (texture && scene3d) {
    activeTexture = texture;
    if (panoMaterial) panoMaterial.uniforms.uMap.value = texture;
    scene3d.background = null;
    dom.body.classList.remove("no-webgl");
  }
  if (state.fallback) {
    dom.body.classList.add("no-webgl");
  }

  rebuildHotspots();
  updateSceneUI(options.first ? false : true);
  updateDockActive();
  syncUrl();
  applyCamera(true);
  updateCompass(true);
  updateHotspots(true);
  pruneTextureCache();
}

function initialFovFor(scene) {
  const aspect = state.viewport.w / Math.max(1, state.viewport.h);
  let fov = scene.initial.fov;
  if (aspect < 1) {
    fov = Math.min(96, fov * (1 + (1 - aspect) * 0.58));
  }
  return clamp(fov, MIN_FOV, MAX_FOV);
}

function updateSceneUI(animate = true) {
  const scene = state.current;
  if (!scene) return;
  const total = state.scenes.length;
  const number = String(state.index + 1).padStart(2, "0");
  const chapter = CHAPTERS[state.index] || "漫游";
  const next = nextScene();

  dom.spotGhost.textContent = number;
  dom.spotCurrent.textContent = number;
  dom.spotTotal.textContent = String(total).padStart(2, "0");
  dom.spotChapter.textContent = `CHAPTER ${number} · ${chapter}`;
  dom.spotEn.textContent = scene.en;
  dom.spotTitle.textContent = scene.title;
  dom.spotPlace.textContent = scene.place;
  dom.spotDesc.textContent = scene.desc;
  dom.spotTags.replaceChildren(
    ...scene.tags.map((tag) => {
      const span = document.createElement("span");
      span.textContent = tag;
      return span;
    })
  );

  const isLast = state.index === total - 1;
  dom.nextKicker.textContent = isLast ? "START OVER" : "NEXT STOP";
  dom.nextTitle.textContent = next.short;
  dom.nextBtn.setAttribute("aria-label", isLast ? `回到起点：${next.title}` : `下一站：${next.title}`);
  dom.nextBtn.dataset.slug = next.slug;

  document.title = `${scene.title} · 云上六职`;

  if (animate && !reducedMotion) {
    dom.spot.classList.remove("is-refreshing");
    // Force a style flush so the animation restarts for every new stop.
    void dom.spot.offsetWidth;
    dom.spot.classList.add("is-refreshing");
    window.setTimeout(() => dom.spot.classList.remove("is-refreshing"), 760);
  }
}

function nextScene() {
  return state.scenes[(state.index + 1) % state.scenes.length];
}

function prevScene() {
  return state.scenes[(state.index - 1 + state.scenes.length) % state.scenes.length];
}

function syncUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("intro");
    if (state.current && state.current.slug !== state.scenes[0].slug) {
      url.searchParams.set("scene", state.current.slug);
    } else {
      url.searchParams.delete("scene");
    }
    url.hash = "";
    window.history.replaceState(null, "", url.pathname + url.search);
  } catch (_) {
    /* file:// or sandboxed contexts can reject history operations */
  }
}

/* --------------------------------- veil ---------------------------------- */

function showVeil(target) {
  dom.veilBg.style.backgroundImage = `url("${target.assets.preview}")`;
  dom.veilTitle.textContent = `前往 · ${target.short}`;
  dom.veil.classList.add("is-active");
  dom.veil.setAttribute("aria-hidden", "false");
}

function hideVeil() {
  dom.veil.classList.remove("is-active");
  dom.veil.setAttribute("aria-hidden", "true");
}

/* ------------------------------- textures -------------------------------- */

async function getTexture(scene, options = {}) {
  const slug = scene.slug;
  const existing = textureCache.get(slug);
  if (existing) {
    if (existing.texture) {
      touchTexture(slug);
      return existing.texture;
    }
    if (existing.promise) {
      try {
        return await existing.promise;
      } catch (_) {
        /* retry below with a fresh entry */
      }
    }
  }

  const urls =
    qualityPref === "high"
      ? [scene.assets.high, scene.assets.mid, scene.assets.preview]
      : qualityPref === "low"
        ? [scene.assets.mid, scene.assets.preview]
        : useHighQuality
          ? [scene.assets.high, scene.assets.mid, scene.assets.preview]
          : [scene.assets.mid, scene.assets.preview];

  const entry = { texture: null, promise: null };
  textureCache.set(slug, entry);
  entry.promise = (async () => {
    let lastError = null;
    for (const url of urls) {
      try {
        const texture = await loadTexture(url, (event) => {
          if (typeof options.onProgress === "function") options.onProgress(event);
        });
        if (textureCache.get(slug) !== entry) {
          texture.dispose();
          const current = textureCache.get(slug);
          if (current && current.texture) return current.texture;
        }
        configureTexture(texture);
        entry.texture = texture;
        touchTexture(slug);
        return texture;
      } catch (error) {
        lastError = error;
      }
    }
    if (textureCache.get(slug) === entry) textureCache.delete(slug);
    throw lastError || new Error("No panorama source available");
  })();

  return entry.promise;
}

function loadTexture(url, onProgress) {
  return new Promise((resolve, reject) => {
    textureLoader.load(
      url,
      (texture) => resolve(texture),
      (event) => {
        if (typeof onProgress === "function") onProgress(event);
      },
      () => reject(new Error(`Texture load failed: ${url}`))
    );
  });
}

function configureTexture(texture) {
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  texture.needsUpdate = true;
}

function touchTexture(slug) {
  const entry = textureCache.get(slug);
  if (!entry) return;
  textureCache.delete(slug);
  textureCache.set(slug, entry);
}

function pruneTextureCache() {
  const maxTextures = uaMobile ? 1 : 2;
  let textured = 0;
  for (const entry of textureCache.values()) if (entry.texture) textured += 1;
  if (textured <= maxTextures) return;

  for (const [slug, entry] of [...textureCache.entries()]) {
    if (textured <= maxTextures) break;
    if (slug === state.current.slug) continue;
    if (entry.texture) {
      if (activeTexture === entry.texture) continue;
      entry.texture.dispose();
      entry.texture = null;
      entry.promise = null;
      textureCache.delete(slug);
      textured -= 1;
    }
  }
}

function schedulePrefetch() {
  window.clearTimeout(autoPrefetchTimer);
  if (!state.entered || state.fallback || state.auto) return;
  if (navigator.connection && (navigator.connection.saveData || /(^|-)2g$/.test(navigator.connection.effectiveType || ""))) {
    return;
  }
  const next = nextScene();
  if (!next || textureCache.has(next.slug)) return;
  autoPrefetchTimer = window.setTimeout(() => {
    if (!state.entered || state.fallback || state.transitioning || state.auto) return;
    getTexture(next)
      .then(() => pruneTextureCache())
      .catch(() => {
        /* silent prefetch failure — it will be retried on navigation */
      });
  }, 1400);
}

function updateLoadProgress(event) {
  if (event && event.total > 0 && event.loaded > 0) {
    const ratio = clamp(event.loaded / event.total, 0, 1);
    const eased = 11 + ratio * 84;
    updateProgress(Math.min(96, eased));
  } else if (event) {
    const elapsed = performance.now() - initStartTime;
    updateProgress(Math.min(86, 17 + elapsed / 180));
  }
}

function updateProgress(value) {
  const p = Math.round(clamp(value, 0, 100));
  if (dom.introProgress) dom.introProgress.style.width = `${p}%`;
  if (dom.introProgressBar) dom.introProgressBar.setAttribute("aria-valuenow", String(p));
}

/* -------------------------------- hotspots ------------------------------- */

function rebuildHotspots() {
  dom.hotLayer.replaceChildren();
  state.hotspots = [];
  const scene = state.current;
  if (!scene) return;
  const next = nextScene();

  scene.hotspots.forEach((hotspot) => {
    const target = state.bySlug.get(hotspot.target);
    if (!target || target.slug === scene.slug) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hotspot";
    if (target.slug === next.slug) button.classList.add("hotspot--next");
    button.dataset.target = target.slug;
    button.setAttribute("aria-label", `飞往${target.title}`);
    button.innerHTML = `
      <span class="hotspot__dot" aria-hidden="true"></span>
      <span class="hotspot__label">${escapeHtml(hotspot.label)}</span>
      <span class="hotspot__tag" aria-hidden="true">${target.slug === next.slug ? "下一站" : "飞往"}</span>
      <svg class="hotspot__arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3.5 12.5 12 4M6 4h6v6"/>
      </svg>`;
    button.style.opacity = "0";
    button.style.pointerEvents = "none";
    button.addEventListener("click", () => goTo(target.slug));
    dom.hotLayer.appendChild(button);
    state.hotspots.push({
      el: button,
      target: target.slug,
      h: hotspot.h,
      // 720yun stores atv with "down" as positive; our camera pitch uses "up" as positive.
      v: -hotspot.v,
      visible: false,
    });
  });
  state.lastHotspotVisible = false;
}

function updateHotspots(force = false) {
  if (!state.ready) return;
  if (!state.hotspots.length) return;
  if (state.fallback || state.transitioning) {
    hideAllHotspots();
    return;
  }
  const width = state.viewport.w;
  const height = state.viewport.h;
  const deg = Math.PI / 180;
  const hRad = state.h * deg;
  const vRad = state.v * deg;
  const camDirX = Math.sin(hRad) * Math.cos(vRad);
  const camDirY = Math.sin(vRad);
  const camDirZ = -Math.cos(hRad) * Math.cos(vRad);
  const vector = new THREE.Vector3();
  const overlayVisible = shouldShowHotspots();

  for (const item of state.hotspots) {
    if (!overlayVisible) {
      setHotspotVisible(item, false);
      continue;
    }
    const hr = item.h * deg;
    const vr = item.v * deg;
    const xDir = Math.sin(hr) * Math.cos(vr);
    const yDir = Math.sin(vr);
    const zDir = -Math.cos(hr) * Math.cos(vr);
    const facing = xDir * camDirX + yDir * camDirY + zDir * camDirZ;
    if (facing < 0.12) {
      setHotspotVisible(item, false);
      continue;
    }

    vector.set(xDir, yDir, zDir).multiplyScalar(20).add(camera.position);
    vector.project(camera);
    const screenX = (vector.x * 0.5 + 0.5) * width;
    const screenY = (-vector.y * 0.5 + 0.5) * height;
    const inView =
      vector.z > -1 &&
      vector.z < 1 &&
      screenX > Math.min(86, width * 0.13) &&
      screenX < width - Math.min(86, width * 0.13) &&
      screenY > 86 &&
      screenY < height - 96;

    if (!inView) {
      setHotspotVisible(item, false);
      continue;
    }
    item.x = screenX;
    item.y = screenY;
    if (force || item.visible) {
      item.el.style.transform = `translate3d(${screenX.toFixed(1)}px, ${screenY.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
    setHotspotVisible(item, true);
  }
}

function shouldShowHotspots() {
  if (!state.entered) return false;
  if (state.modalOpen) return false;
  if (state.current === null) return false;
  return true;
}

function setHotspotVisible(item, visible) {
  if (visible) {
    if (item.x !== undefined) {
      item.el.style.transform = `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
    item.el.style.opacity = "1";
    item.el.style.pointerEvents = "auto";
    if (!item.visible) {
      item.visible = true;
      item.el.classList.add("is-visible");
    }
  } else if (item.visible) {
    item.visible = false;
    item.el.classList.remove("is-visible");
    item.el.style.opacity = "0";
    item.el.style.pointerEvents = "none";
  }
}

function hideAllHotspots() {
  for (const item of state.hotspots) setHotspotVisible(item, false);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
  });
}

/* -------------------------------- render loop ---------------------------- */

function startRenderLoop() {
  if (state.fallback || animationLoopRunning) return;
  animationLoopRunning = true;
  lastFrameTime = performance.now();
  requestAnimationFrame(frame);
}

function frame(now) {
  if (state.fallback) {
    animationLoopRunning = false;
    return;
  }
  const dt = clamp((now - lastFrameTime) / 1000, 0, 0.05);
  lastFrameTime = now;

  if (state.auto && !state.dragging && !state.transitioning && state.entered && !state.modalOpen) {
    state.targetH = wrapDeg(state.targetH + AUTO_SPEED * dt);
  }

  updateFlight(dt);

  const smooth = 1 - Math.exp(-dt * 11);
  if (!state.dragging) {
    state.h = wrapDeg(state.h + shortestDelta(state.h, state.targetH) * smooth);
    state.v += (state.targetV - state.v) * smooth;
  }
  state.fov += (state.targetFov - state.fov) * (1 - Math.exp(-dt * 13));
  state.v = clamp(state.v, -MAX_V, MAX_V);
  state.fov = clamp(state.fov, MIN_FOV, MAX_FOV);

  applyCamera(false);
  const viewMoved =
    state.h !== lastFrameH ||
    state.v !== lastFrameV ||
    state.fov !== lastFrameFov ||
    state.flight.x !== lastFrameX ||
    state.flight.y !== lastFrameY ||
    state.flight.z !== lastFrameZ ||
    state.flight.roll !== lastFrameRoll;
  if (viewMoved) {
    lastFrameH = state.h;
    lastFrameV = state.v;
    lastFrameFov = state.fov;
    lastFrameX = state.flight.x;
    lastFrameY = state.flight.y;
    lastFrameZ = state.flight.z;
    lastFrameRoll = state.flight.roll;
    updateCompass(false);
    updateHotspots(false);
  }
  renderer.render(scene3d, camera);
  requestAnimationFrame(frame);
}

function applyCamera(force) {
  if (!camera) return;
  const deg = Math.PI / 180;
  camera.rotation.set(state.v * deg, -state.h * deg, state.flight.roll, "YXZ");
  camera.position.set(state.flight.x, state.flight.y, state.flight.z);
  if (Math.abs(camera.fov - state.fov) > 0.001 || force) {
    camera.fov = state.fov;
    camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}

/* -------------------------------- compass -------------------------------- */

function setupCompassTicks() {
  for (let angle = 0; angle < 360; angle += 15) {
    const tick = document.createElement("span");
    tick.className = "compass__tick" + (angle % 90 === 0 ? " compass__tick--major" : "");
    tick.style.transform = `rotate(${angle}deg) translateY(-38px)`;
    tick.setAttribute("aria-hidden", "true");
    dom.compassDial.appendChild(tick);
  }
}

function updateCompass(force) {
  if (!state.current) return;
  let heading = (state.h - state.current.north) % 360;
  if (heading < 0) heading += 360;
  const rounded = Math.round(heading) % 360;
  if (!force && rounded === state.lastBearing) return;
  state.lastBearing = rounded;

  dom.compassDial.style.transform = `rotate(${-heading.toFixed(2)}deg)`;
  const octant = Math.round(heading / 45) % 8;
  const cardinal = CARDINALS[octant];
  const label = `${cardinal} · ${String(rounded).padStart(3, "0")}°`;
  dom.bearing.textContent = label;
  dom.compass.setAttribute("aria-label", `当前朝向：${cardinal} ${rounded} 度`);
}

/* ---------------------------------- dock --------------------------------- */

function setupDock() {
  dom.spotTotal.textContent = String(state.scenes.length).padStart(2, "0");
  const fragment = document.createDocumentFragment();
  state.scenes.forEach((scene, index) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "stop";
    button.dataset.slug = scene.slug;
    button.setAttribute("aria-label", `第 ${index + 1} 站：${scene.title}`);
    button.innerHTML = `
      <span class="stop__frame">
        <img src="${scene.assets.thumb}" alt="" loading="lazy" decoding="async" draggable="false" />
        <span class="stop__num" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>
      </span>
      <span class="stop__name">${escapeHtml(scene.short)}</span>`;
    button.addEventListener("click", () => {
      if (state.transitioning) {
        state.queuedSlug = scene.slug;
        return;
      }
      if (scene.slug === state.current.slug) {
        resetView();
      } else {
        goTo(scene.slug);
      }
    });
    li.appendChild(button);
    fragment.appendChild(li);
  });
  dom.dockList.replaceChildren(fragment);
}

function updateDockActive() {
  const buttons = dom.dockList.querySelectorAll(".stop");
  buttons.forEach((button) => {
    const active = button.dataset.slug === state.current.slug;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });
  const active = dom.dockList.querySelector(".stop.is-active");
  if (active) {
    const targetLeft = active.offsetLeft - (dom.dockList.clientWidth - active.offsetWidth) / 2;
    dom.dockList.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }
}

/* --------------------------------- input --------------------------------- */

function resetFlightPosition(clearKeys = false) {
  const flight = state.flight;
  flight.x = 0;
  flight.y = 0;
  flight.z = 0;
  flight.vx = 0;
  flight.vy = 0;
  flight.vz = 0;
  flight.roll = 0;
  if (clearKeys) {
    flight.keys.clear();
    flight.active = false;
  }
  lastFrameX = NaN;
  lastFrameY = NaN;
  lastFrameZ = NaN;
  lastFrameRoll = NaN;
  lastFrameH = NaN;
  lastFrameV = NaN;
  lastFrameFov = NaN;
  updateFlightHud(true);
}

function clearFlight(zeroVelocity = true) {
  const flight = state.flight;
  flight.keys.clear();
  flight.active = false;
  if (zeroVelocity) {
    flight.vx = 0;
    flight.vy = 0;
    flight.vz = 0;
  }
  updateFlightHud(true);
}

function updateFlight(dt) {
  if (!camera) return;
  const flight = state.flight;
  const keys = flight.keys;
  const canFly =
    state.entered && !state.fallback && !state.modalOpen && !state.transitioning && !state.auto;
  const forward = canFly ? (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0) : 0;
  const strafe = canFly ? (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0) : 0;
  const lift = canFly ? (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0) : 0;
  const boost = keys.has("ShiftLeft") || keys.has("ShiftRight") ? FLIGHT.boost : 1;

  const planeLength = Math.hypot(forward, strafe);
  const normForward = planeLength > 0 ? forward / planeLength : 0;
  const normStrafe = planeLength > 0 ? strafe / planeLength : 0;
  const hRad = state.h * (Math.PI / 180);
  const speed = FLIGHT.speed * boost;
  const targetVX = (Math.sin(hRad) * normForward + Math.cos(hRad) * normStrafe) * speed;
  const targetVZ = (-Math.cos(hRad) * normForward + Math.sin(hRad) * normStrafe) * speed;
  const targetVY = lift * FLIGHT.liftSpeed * boost;
  const response = 1 - Math.exp(-dt * FLIGHT.response);
  flight.vx += (targetVX - flight.vx) * response;
  flight.vz += (targetVZ - flight.vz) * response;
  flight.vy += (targetVY - flight.vy) * response;
  flight.x += flight.vx * dt;
  flight.y += flight.vy * dt;
  flight.z += flight.vz * dt;

  // Keep the camera inside a soft cylindrical flight envelope. The radial
  // component of velocity is cancelled at the boundary so it does not jitter.
  const distance = Math.hypot(flight.x, flight.z);
  if (distance > FLIGHT.limitXZ) {
    const factor = FLIGHT.limitXZ / distance;
    flight.x *= factor;
    flight.z *= factor;
    const nx = flight.x / FLIGHT.limitXZ;
    const nz = flight.z / FLIGHT.limitXZ;
    const outward = flight.vx * nx + flight.vz * nz;
    if (outward > 0) {
      flight.vx -= outward * nx;
      flight.vz -= outward * nz;
    }
  }
  if (flight.y > FLIGHT.limitUp) {
    flight.y = FLIGHT.limitUp;
    if (flight.vy > 0) flight.vy = 0;
  } else if (flight.y < -FLIGHT.limitDown) {
    flight.y = -FLIGHT.limitDown;
    if (flight.vy < 0) flight.vy = 0;
  }

  const targetRoll = planeLength > 0 ? normStrafe * FLIGHT.bank : 0;
  flight.roll += (targetRoll - flight.roll) * (1 - Math.exp(-dt * 6));
  flight.active = planeLength > 0 || lift !== 0;
  updateFlightHud(false);
}

function updateFlightHud(force = false) {
  if (!dom.flightHud || !dom.flightState) return;
  const flight = state.flight;
  const active = Boolean(flight.active);
  const boost =
    active && (flight.keys.has("ShiftLeft") || flight.keys.has("ShiftRight"));
  const key = active ? (boost ? "boost" : "active") : "idle";
  if (!force && key === lastFlightHudKey) return;
  lastFlightHudKey = key;
  dom.flightHud.classList.toggle("is-active", active);
  dom.flightHud.classList.toggle("is-boost", boost);
  dom.flightState.textContent = active ? (boost ? "加速巡航" : "飞行中") : "按 WASD 起飞";
}

function setAuto(enabled) {
  if (state.fallback) enabled = false;
  state.auto = Boolean(enabled);
  dom.autoBtn.classList.toggle("is-on", state.auto);
  dom.autoBtn.setAttribute("aria-pressed", String(state.auto));
  dom.autoBtn.title = state.auto ? "暂停自动环视" : "自动环视";
  if (state.auto) {
    clearFlight(true);
    state.targetH = state.h;
    state.targetV = state.v;
    if (state.targetFov > 86) state.targetFov = 78;
    state.queuedSlug = null;
  }
}

function resetView() {
  if (!state.current || state.transitioning) return;
  if (state.auto) setAuto(false);
  const scene = state.current;
  const target = initialFovFor(scene);
  if (state.fallback) {
    showToast("当前为静态预览，视角已还原");
    return;
  }
  resetFlightPosition(false);
  state.targetH = wrapDeg(state.h + shortestDelta(state.h, scene.initial.h));
  state.targetV = scene.initial.v;
  state.targetFov = target;
  state.targetH = wrapDeg(state.targetH);
  if (!reducedMotion) {
    dom.spot.classList.remove("is-refreshing");
    void dom.spot.offsetWidth;
    dom.spot.classList.add("is-refreshing");
    window.setTimeout(() => dom.spot.classList.remove("is-refreshing"), 760);
  }
}

function bindUi() {
  dom.brandBtn.addEventListener("click", () => {
    if (!state.entered || state.transitioning) return;
    if (state.current.slug === state.scenes[0].slug) resetView();
    else goTo(state.scenes[0].slug);
  });

  dom.enterBtn.addEventListener("click", () => {
    if (!state.ready || dom.enterBtn.disabled) return;
    dom.enterBtn.disabled = true;
    enterExperience(false);
  });

  dom.nextBtn.addEventListener("click", () => {
    if (!state.entered) return;
    goTo(nextScene().slug);
  });
  dom.prevBtn.addEventListener("click", () => {
    if (!state.entered) return;
    goTo(prevScene().slug);
  });
  dom.nextDockBtn.addEventListener("click", () => {
    if (!state.entered) return;
    goTo(nextScene().slug);
  });
  dom.resetViewBtn.addEventListener("click", resetView);
  dom.resetToolBtn.addEventListener("click", resetView);
  dom.autoBtn.addEventListener("click", () => {
    if (state.transitioning) return;
    setAuto(!state.auto);
  });
  dom.fullscreenBtn.addEventListener("click", toggleFullscreen);

  dom.aboutBtn.addEventListener("click", openAbout);
  dom.aboutClose.addEventListener("click", closeAbout);
  dom.aboutDialog.addEventListener("click", (event) => {
    if (event.target === dom.aboutDialog) closeAbout();
  });
  dom.aboutDialog.addEventListener("close", () => {
    state.modalOpen = false;
    dom.body.classList.remove("is-modal-open");
    updateHotspots(true);
  });

  document.addEventListener("fullscreenchange", updateFullscreenLabel);
  window.addEventListener("resize", onResize);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", () => clearFlight(true));
  document.addEventListener("visibilitychange", () => {
    lastFrameTime = performance.now();
    if (document.hidden) clearFlight(true);
  });
}

function enterExperience(skipped) {
  if (state.entered) return;
  state.entered = true;
  dom.enterBtn.disabled = true;
  window.requestAnimationFrame(() => {
    updateHotspots(true);
    updateCompass(true);
  });
  if (skipped) {
    dom.intro.hidden = true;
    dom.intro.classList.remove("is-leaving");
  } else {
    dom.intro.classList.add("is-leaving");
    dom.intro.setAttribute("aria-hidden", "true");
    window.setTimeout(
      () => {
        dom.intro.hidden = true;
      },
      reducedMotion ? 20 : 980
    );
  }
  window.setTimeout(
    () => {
      if (!state.fallback) {
        showToast("WASD 飞行 · Q/E 升降 · 拖动环视 · 点击标签前往下一站", 4200);
      } else {
        showToast("影像志 · 使用下方站点切换预览", 3200);
      }
      schedulePrefetch();
    },
    skipped ? 360 : 1150
  );
}

function openAbout() {
  if (!state.entered) return;
  if (state.auto) setAuto(false);
  clearFlight(true);
  state.modalOpen = true;
  dom.body.classList.add("is-modal-open");
  hideAllHotspots();
  if (typeof dom.aboutDialog.showModal === "function") {
    if (!dom.aboutDialog.open) dom.aboutDialog.showModal();
  } else {
    dom.aboutDialog.setAttribute("open", "");
  }
  window.setTimeout(() => dom.aboutClose.focus({ preventScroll: true }), 30);
}

function closeAbout() {
  if (typeof dom.aboutDialog.close === "function" && dom.aboutDialog.open) {
    dom.aboutDialog.close();
  } else {
    dom.aboutDialog.removeAttribute("open");
    state.modalOpen = false;
    dom.body.classList.remove("is-modal-open");
  }
}

async function toggleFullscreen() {
  const root = document.documentElement;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (root.requestFullscreen) {
      await root.requestFullscreen();
    } else {
      showToast("当前浏览器不支持全屏，请使用浏览器菜单中的全屏功能");
    }
  } catch (error) {
    console.warn("[云上六职] 全屏切换失败", error);
    showToast("无法进入全屏，请检查浏览器权限");
  }
}

function updateFullscreenLabel() {
  const label = dom.fullscreenBtn.querySelector("span");
  const isFull = Boolean(document.fullscreenElement);
  if (label) label.textContent = isFull ? "退出全屏" : "全屏";
  dom.fullscreenBtn.title = isFull ? "退出全屏" : "全屏浏览";
  dom.fullscreenBtn.setAttribute("aria-label", isFull ? "退出全屏" : "进入全屏");
}

function onResize() {
  window.cancelAnimationFrame(resizeRaf);
  resizeRaf = window.requestAnimationFrame(() => {
    updateViewport();
    if (renderer) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, uaMobile ? 1.75 : 2));
      renderer.setSize(state.viewport.w, state.viewport.h, false);
    }
    if (camera) {
      camera.aspect = state.viewport.w / Math.max(1, state.viewport.h);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    }
    updateHotspots(true);
  });
}

function updateViewport() {
  state.viewport.w = Math.max(1, window.innerWidth);
  state.viewport.h = Math.max(1, window.innerHeight);
}

function onKeyDown(event) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  const tag = (event.target && event.target.tagName) || "";
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;

  const code = event.code || "";

  // Let a first W/A/S/D (or Enter) start the tour straight from the title card,
  // so the flight controls never feel dead just because the intro was not clicked.
  if (!state.entered) {
    const enterKey = FLIGHT_CODES.has(code) || code === "Enter" || code === "NumpadEnter";
    if (!enterKey || !state.ready || !dom.enterBtn || dom.enterBtn.disabled) return;
    event.preventDefault();
    dom.enterBtn.disabled = true;
    enterExperience(false);
    if (!state.fallback && FLIGHT_CODES.has(code)) state.flight.keys.add(code);
    return;
  }
  if (state.modalOpen) return;

  if (FLIGHT_CODES.has(code)) {
    event.preventDefault();
    if (state.fallback) {
      if (!event.repeat) showToast("当前为静态预览，无法启动无人机飞行", 2200);
      return;
    }
    if (state.transitioning) return;
    if (state.auto) setAuto(false);
    state.flight.keys.add(code);
    return;
  }
  if (SHIFT_CODES.has(code)) {
    if (!state.fallback && !state.transitioning) state.flight.keys.add(code);
    return;
  }

  const key = event.key;
  let handled = true;
  switch (key) {
    case "ArrowLeft":
      state.targetH = wrapDeg(state.targetH - 7);
      break;
    case "ArrowRight":
      state.targetH = wrapDeg(state.targetH + 7);
      break;
    case "ArrowUp":
      state.targetV = clamp(state.targetV + 4.5, -MAX_V, MAX_V);
      break;
    case "ArrowDown":
      state.targetV = clamp(state.targetV - 4.5, -MAX_V, MAX_V);
      break;
    case "+":
    case "=":
      state.targetFov = clamp(state.targetFov * 0.9, MIN_FOV, MAX_FOV);
      break;
    case "-":
    case "_":
      state.targetFov = clamp(state.targetFov * 1.11, MIN_FOV, MAX_FOV);
      break;
    case "0":
    case "r":
    case "R":
      resetView();
      break;
    case "f":
    case "F":
      toggleFullscreen();
      break;
    case "i":
    case "I":
      openAbout();
      break;
    case " ":
      if (tag !== "BUTTON" && tag !== "A" && !state.fallback) {
        event.preventDefault();
        setAuto(!state.auto);
        return;
      }
      handled = false;
      break;
    default:
      handled = false;
  }
  if (handled) event.preventDefault();
}

function onKeyUp(event) {
  const code = event.code || "";
  if (!FLIGHT_CODES.has(code) && !SHIFT_CODES.has(code)) return;
  if (!state.flight.keys.delete(code)) return;
  state.flight.active = [...FLIGHT_CODES].some((item) => state.flight.keys.has(item));
  updateFlightHud(true);
}

/* -------------------------------- notices -------------------------------- */

function showToast(message, duration = 2600) {
  window.clearTimeout(toastTimer);
  dom.toast.textContent = message;
  dom.toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => dom.toast.classList.remove("is-visible"), duration);
}

function showIntroNotice(message) {
  dom.introError.textContent = message;
  dom.introError.hidden = false;
}

function showFatal(message) {
  state.ready = false;
  if (dom.introError) {
    dom.introError.textContent = message;
    dom.introError.hidden = false;
  }
  if (dom.enterLabel) dom.enterLabel.textContent = "载入失败";
  if (dom.enterBtn) dom.enterBtn.disabled = true;
  if (dom.enterBtn) dom.enterBtn.classList.remove("is-loading");
  dom.body.classList.remove("is-loading");
}

/* -------------------------------- debugging ------------------------------ */

window.__yunshang = {
  get scene() {
    return state.current ? state.current.slug : null;
  },
  get view() {
    return { h: state.h, v: state.v, fov: state.fov, auto: state.auto, entered: state.entered };
  },
  get flight() {
    const flight = state.flight;
    return {
      x: flight.x,
      y: flight.y,
      z: flight.z,
      roll: flight.roll,
      active: flight.active,
      keys: [...flight.keys],
    };
  },
  get mode() {
    return state.fallback ? "fallback" : "webgl";
  },
  goTo,
  resetView,
  setAuto,
};
