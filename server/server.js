'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { PNG } = require('pngjs');

const PORT = Number(process.env.PORT) || 5050;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const PLAYER_TTL_MS = 10 * 60 * 1000;
const TEXTURE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 240;
const MAX_TEXTURE_BYTES = 6 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ALLOWED_TEXTURE_HOSTS = new Set([
  'textures.minecraft.net',
  'playerdb.co',
  'crafthead.net',
  'crafatar.com',
  'minotar.net',
  'mc-heads.net',
  'api.mineatar.io',
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
};

const playerCache = new Map();
const textureCache = new Map();
const inflightPlayers = new Map();

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function cacheSet(cache, key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
}

function cacheGet(cache, key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}

function secureTextureUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'http:') u.protocol = 'https:';
    if (u.protocol !== 'https:') return null;
    if (!ALLOWED_TEXTURE_HOSTS.has(u.hostname.toLowerCase())) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function proxyTexturePath(rawUrl) {
  const safe = secureTextureUrl(rawUrl);
  if (!safe) return null;
  return `/api/texture?url=${encodeURIComponent(safe)}`;
}

function dashedUuid(raw) {
  const clean = String(raw || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return null;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'SkinAtelier/1.0 (local Minecraft skin viewer)',
        Accept: 'application/json, image/png, image/*;q=0.8, */*;q=0.5',
        ...(options.headers || {}),
      },
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function decodeTexturesProperty(properties) {
  if (!Array.isArray(properties)) return {};
  const entry = properties.find((item) => item && item.name === 'textures' && typeof item.value === 'string');
  if (!entry) return {};
  try {
    const normalized = entry.value.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(Buffer.from(normalized, 'base64').toString('utf8'));
    return decoded && typeof decoded === 'object' && decoded.textures ? decoded.textures : {};
  } catch {
    return {};
  }
}

async function fromPlayerDb(username) {
  let response;
  try {
    response = await fetchWithTimeout(
      `https://playerdb.co/api/player/minecraft/${encodeURIComponent(username)}`,
      {},
      9000,
    );
  } catch (error) {
    throw new AppError(502, 'UPSTREAM_TIMEOUT', 'PlayerDB 暂时没有响应，请稍后再试', { upstream: 'playerdb', reason: error.name });
  }
  let body = null;
  try {
    body = await response.json();
  } catch {
    // handled below
  }
  if (response.status === 404 || (body && body.success === false && /not found|no player/i.test(String(body.message)))) {
    throw new AppError(404, 'PLAYER_NOT_FOUND', `没有找到玩家「${username}」，请检查名字大小写或是否为正版 Java 账号`);
  }
  if (!response.ok || !body || body.success === false || !body.data?.player) {
    throw new AppError(502, 'UPSTREAM_ERROR', 'PlayerDB 返回了异常结果，请稍后再试', { upstream: 'playerdb', status: response.status });
  }
  const p = body.data.player;
  const textures = decodeTexturesProperty(p.properties);
  const skinUrl = secureTextureUrl(textures.SKIN?.url || p.skin_texture);
  const capeUrl = secureTextureUrl(textures.CAPE?.url || p.cape_texture);
  const elytraUrl = secureTextureUrl(textures.ELYTRA?.url);
  const textureId = p.id || p.raw_id || null;
  const uuid = dashedUuid(textureId);
  if (!p.username || !skinUrl) {
    throw new AppError(502, 'INVALID_PROFILE', '该玩家档案缺少皮肤贴图，暂时无法预览');
  }
  return {
    username: p.username,
    uuid: uuid || '',
    skinTextureUrl: skinUrl,
    capeTextureUrl: capeUrl || null,
    elytraTextureUrl: elytraUrl || null,
    modelMeta: textures.SKIN?.metadata?.model === 'slim' ? 'slim' : null,
    source: 'PlayerDB',
    sourceLabel: 'PlayerDB 档案',
    nameHistory: Array.isArray(p.name_history) ? p.name_history.map((n) => n.name).filter(Boolean) : [],
  };
}

async function fromMojang(username) {
  let lookup;
  try {
    lookup = await fetchWithTimeout(
      `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`,
      {},
      4200,
    );
  } catch (error) {
    throw new AppError(502, 'UPSTREAM_TIMEOUT', 'Mojang 档案接口暂时超时', { upstream: 'mojang', reason: error.name });
  }
  if (lookup.status === 204 || lookup.status === 404) {
    throw new AppError(404, 'PLAYER_NOT_FOUND', `没有找到玩家「${username}」，请检查名字拼写`);
  }
  if (lookup.status === 429) {
    throw new AppError(429, 'RATE_LIMITED', 'Mojang 接口正在限流，请稍等片刻');
  }
  if (!lookup.ok) {
    throw new AppError(502, 'UPSTREAM_ERROR', 'Mojang 档案接口返回异常', { upstream: 'mojang', status: lookup.status });
  }
  const basic = await lookup.json();
  if (!basic?.id) throw new AppError(404, 'PLAYER_NOT_FOUND', `没有找到玩家「${username}」`);

  let profileRes;
  try {
    profileRes = await fetchWithTimeout(
      `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(basic.id)}`,
      {},
      6500,
    );
  } catch (error) {
    throw new AppError(502, 'UPSTREAM_TIMEOUT', 'Mojang 会话档案接口暂时超时', { upstream: 'mojang-session', reason: error.name });
  }
  if (!profileRes.ok) {
    throw new AppError(502, 'UPSTREAM_ERROR', 'Mojang 会话档案接口返回异常', { upstream: 'mojang-session', status: profileRes.status });
  }
  const profile = await profileRes.json();
  const textures = decodeTexturesProperty(profile.properties);
  const skinUrl = secureTextureUrl(textures.SKIN?.url);
  if (!profile.name || !skinUrl) {
    throw new AppError(502, 'INVALID_PROFILE', '该玩家档案缺少皮肤贴图，暂时无法预览');
  }
  return {
    username: profile.name,
    uuid: dashedUuid(profile.id || basic.id) || '',
    skinTextureUrl: skinUrl,
    capeTextureUrl: secureTextureUrl(textures.CAPE?.url),
    elytraTextureUrl: secureTextureUrl(textures.ELYTRA?.url),
    modelMeta: textures.SKIN?.metadata?.model === 'slim' ? 'slim' : null,
    source: 'Mojang',
    sourceLabel: 'Mojang 官方档案',
    nameHistory: [],
  };
}

async function resolveProfileOnce(username) {
  const tasks = [fromMojang(username), fromPlayerDb(username)];
  const results = await Promise.allSettled(tasks);
  const profiles = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  // The official Mojang profile is authoritative. PlayerDB can stay stale for
  // a while (for example reporting no cape after a player has equipped one),
  // so never let a faster PlayerDB response override a valid official one.
  const official = profiles.find((profile) => profile.source === 'Mojang');
  if (official) return official;
  if (profiles.length) return profiles[0];

  const errors = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
  const notFound = errors.find((e) => e instanceof AppError && e.code === 'PLAYER_NOT_FOUND');
  const informative = errors.find((e) => e instanceof AppError && e.code !== 'PLAYER_NOT_FOUND');
  if (notFound) throw notFound;
  if (informative) throw informative;
  throw new AppError(502, 'UPSTREAM_ERROR', '所有玩家档案源暂时不可用，请稍后再试');
}

// Both upstreams can occasionally hiccup at the same moment (rate limits,
// transient DNS/TLS errors). Retry the whole lookup once before giving up, but
// never retry a definitive "player does not exist" answer.
async function resolveProfile(username) {
  try {
    return await resolveProfileOnce(username);
  } catch (error) {
    if (error instanceof AppError && error.code === 'PLAYER_NOT_FOUND') throw error;
    await new Promise((resolve) => setTimeout(resolve, 350));
    return resolveProfileOnce(username);
  }
}

function hasTransparentPixel(png, x0, y0, w, h) {
  for (let y = y0; y < y0 + h; y += 1) {
    for (let x = x0; x < x0 + w; x += 1) {
      const idx = (x + y * png.width) * 4;
      if (png.data[idx + 3] === 0) return true;
    }
  }
  return false;
}

function areaIsSolidColor(png, x0, y0, w, h, r, g, b) {
  for (let y = y0; y < y0 + h; y += 1) {
    for (let x = x0; x < x0 + w; x += 1) {
      const idx = (x + y * png.width) * 4;
      if (png.data[idx] !== r || png.data[idx + 1] !== g || png.data[idx + 2] !== b || png.data[idx + 3] !== 255) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Infer slim vs classic from unused arm pixels. Mirrors skinview-utils' algorithm
 * (for 64x64 skins, HD skins are scaled by width / 64).
 */
function inferModelFromPng(png) {
  if (!png || png.width !== png.height || png.width < 64) return 'classic';
  const scale = png.width / 64;
  if (!Number.isInteger(scale)) return 'classic';
  const rects = [
    [50, 16, 2, 4],
    [54, 20, 2, 12],
    [42, 48, 2, 4],
    [46, 52, 2, 12],
  ];
  const checks = rects.map(([x, y, w, h]) => ({
    transparent: hasTransparentPixel(png, x * scale, y * scale, w * scale, h * scale),
    black: areaIsSolidColor(png, x * scale, y * scale, w * scale, h * scale, 0, 0, 0),
    white: areaIsSolidColor(png, x * scale, y * scale, w * scale, h * scale, 255, 255, 255),
  }));
  const slim =
    checks.some((c) => c.transparent) ||
    checks.every((c) => c.black) ||
    checks.every((c) => c.white);
  return slim ? 'slim' : 'classic';
}

async function downloadTexture(rawUrl) {
  const url = secureTextureUrl(rawUrl);
  if (!url) throw new AppError(400, 'INVALID_TEXTURE_URL', '不支持的贴图地址');
  const cached = cacheGet(textureCache, url);
  if (cached) return cached;

  let response;
  try {
    response = await fetchWithTimeout(url, {}, 12000);
  } catch (error) {
    throw new AppError(502, 'TEXTURE_TIMEOUT', '贴图下载超时', { reason: error.name });
  }
  if (!response.ok) {
    throw new AppError(502, 'TEXTURE_FETCH_FAILED', `贴图源返回 ${response.status}`);
  }
  const type = (response.headers.get('content-type') || '').toLowerCase();
  const isAllowedType = !type || type.startsWith('image/') || type.startsWith('application/octet-stream') || type.startsWith('binary/octet-stream');
  if (!isAllowedType) {
    throw new AppError(502, 'TEXTURE_NOT_IMAGE', '远程资源不是图片');
  }
  const lengthHint = Number(response.headers.get('content-length') || 0);
  if (lengthHint > MAX_TEXTURE_BYTES) {
    throw new AppError(413, 'TEXTURE_TOO_LARGE', '贴图文件过大');
  }
  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_TEXTURE_BYTES) {
    throw new AppError(413, 'TEXTURE_TOO_LARGE', '贴图文件过大');
  }
  const buffer = Buffer.from(arrayBuffer);
  // Some cape textures are served as application/octet-stream, so verify the
  // actual PNG signature instead of trusting only the Content-Type header.
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new AppError(502, 'TEXTURE_NOT_IMAGE', '远程资源不是有效的 PNG 图片');
  }
  const result = {
    buffer,
    contentType: type.startsWith('image/') ? type : 'image/png',
    url,
  };
  cacheSet(textureCache, url, { value: result, expiresAt: Date.now() + TEXTURE_TTL_MS });
  return result;
}

function inspectPng(buffer) {
  try {
    const png = PNG.sync.read(buffer);
    return png;
  } catch {
    return null;
  }
}

async function resolvePlayer(rawName) {
  const username = String(rawName || '').trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
    throw new AppError(400, 'INVALID_USERNAME', '玩家名需为 3–16 位字母、数字或下划线');
  }
  const cacheKey = username.toLowerCase();
  const cached = cacheGet(playerCache, cacheKey);
  if (cached) return { ...cached, cached: true };
  if (inflightPlayers.has(cacheKey)) return inflightPlayers.get(cacheKey);

  const job = (async () => {
    const profile = await resolveProfile(username);
    const [skinRes, capeRes, elytraRes] = await Promise.all([
      downloadTexture(profile.skinTextureUrl),
      profile.capeTextureUrl
        ? downloadTexture(profile.capeTextureUrl).catch(() => null)
        : Promise.resolve(null),
      profile.elytraTextureUrl
        ? downloadTexture(profile.elytraTextureUrl).catch(() => null)
        : Promise.resolve(null),
    ]);
    const skinPng = inspectPng(skinRes.buffer);
    if (!skinPng) throw new AppError(502, 'INVALID_SKIN_PNG', '皮肤文件不是有效的 PNG 图片');

    const skinWidth = skinPng.width;
    const skinHeight = skinPng.height;
    const isLegacy = skinWidth === 64 && skinHeight === 32;
    const inferred = isLegacy ? 'classic' : inferModelFromPng(skinPng);
    const modelSource = profile.modelMeta ? 'metadata' : 'pixels';
    const model = profile.modelMeta || inferred;

    let cape = null;
    if (capeRes) {
      const capePng = inspectPng(capeRes.buffer);
      if (capePng) {
        cape = {
          url: proxyTexturePath(profile.capeTextureUrl),
          sourceUrl: profile.capeTextureUrl,
          width: capePng.width,
          height: capePng.height,
          bytes: capeRes.buffer.length,
          type: 'cape',
        };
      }
    }

    let elytraTexture = null;
    if (elytraRes) {
      const elytraPng = inspectPng(elytraRes.buffer);
      if (elytraPng) {
        elytraTexture = {
          url: proxyTexturePath(profile.elytraTextureUrl),
          sourceUrl: profile.elytraTextureUrl,
          width: elytraPng.width,
          height: elytraPng.height,
          bytes: elytraRes.buffer.length,
        };
      }
    }

    const result = {
      query: username,
      username: profile.username,
      uuid: profile.uuid,
      skin: {
        url: proxyTexturePath(profile.skinTextureUrl),
        sourceUrl: profile.skinTextureUrl,
        width: skinWidth,
        height: skinHeight,
        bytes: skinRes.buffer.length,
        hd: skinWidth > 64 ? skinWidth / 64 : 1,
        legacy: isLegacy,
      },
      cape,
      elytraTexture,
      model,
      modelSource,
      style: {
        key: model,
        label: model === 'slim' ? 'Slim 细臂' : 'Classic 经典',
        armWidth: model === 'slim' ? 3 : 4,
        autoDetected: modelSource === 'pixels',
      },
      textures: {
        skin: Boolean(profile.skinTextureUrl),
        cape: Boolean(cape),
        elytraTexture: Boolean(elytraTexture),
      },
      source: profile.source,
      sourceLabel: profile.sourceLabel,
      nameHistory: profile.nameHistory || [],
      fetchedAt: new Date().toISOString(),
    };
    cacheSet(playerCache, cacheKey, { value: result, expiresAt: Date.now() + PLAYER_TTL_MS });
    return result;
  })();

  inflightPlayers.set(cacheKey, job);
  try {
    return await job;
  } finally {
    inflightPlayers.delete(cacheKey);
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, error) {
  const status = error instanceof AppError ? error.status : 500;
  const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof AppError ? error.message : '服务器开了个小差，请稍后再试';
  if (!(error instanceof AppError)) console.error('[server] Unexpected error:', error);
  sendJson(res, status, { ok: false, error: { code, message, details: error.details || null } });
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try {
    rel = decodeURIComponent(rel);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  const filePath = path.resolve(PUBLIC_DIR, `.${rel}`);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const cacheControl = rel.startsWith('/vendor/') || rel.startsWith('/assets/')
      ? 'public, max-age=86400'
      : 'no-cache';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let parsed;
  try {
    parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  const pathname = parsed.pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET 请求' } }, { Allow: 'GET, HEAD' });
    return;
  }

  try {
    if (pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'skin-atelier',
        time: new Date().toISOString(),
        caches: { players: playerCache.size, textures: textureCache.size },
      });
      return;
    }

    if (pathname === '/api/player') {
      const name = parsed.searchParams.get('name') || '';
      const data = await resolvePlayer(name);
      sendJson(res, 200, { ok: true, data });
      return;
    }

    const playerMatch = pathname.match(/^\/api\/player\/([^/]+)\/?$/);
    if (playerMatch) {
      let name;
      try {
        name = decodeURIComponent(playerMatch[1]);
      } catch {
        throw new AppError(400, 'INVALID_USERNAME', '玩家名格式不正确');
      }
      const data = await resolvePlayer(name);
      sendJson(res, 200, { ok: true, data });
      return;
    }

    if (pathname === '/api/texture') {
      const raw = parsed.searchParams.get('url') || '';
      const texture = await downloadTexture(raw);
      res.writeHead(200, {
        'Content-Type': texture.contentType,
        'Content-Length': texture.buffer.length,
        'Cache-Control': 'public, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(req.method === 'HEAD' ? undefined : texture.buffer);
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: '接口不存在' } });
      return;
    }

    if (req.method === 'HEAD') {
      // static handler handles HEAD after stat
    }
    serveStatic(req, res, pathname);
  } catch (error) {
    sendError(res, error);
  } finally {
    if (pathname.startsWith('/api/')) {
      const ms = Date.now() - started;
      if (process.env.LOG_REQUESTS !== '0') console.log(`[api] ${req.method} ${pathname}${parsed.search ? '?' + parsed.search.slice(1) : ''} ${ms}ms`);
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Skin Atelier running at http://localhost:${PORT}`);
  console.log(`Static root: ${PUBLIC_DIR}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));