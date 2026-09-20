/* dem.js — relief mondial par tuiles terrain-RGB (AWS Terrarium).
   Sans clé, CORS ouvert, couverture mondiale (~30 m à z12, ~10 m à z14).
   On maintient un cache de tuiles décodées et on échantillonne en bilinéaire ;
   les calculs de plané appellent elevAt() de façon synchrone après ensure().

   La mer est ramenée à 0 : Terrarium porte la bathymétrie en négatif, qui n'a
   aucun sens comme « sol » pour un plané au-dessus de l'eau. */
'use strict';

import { D2R, R2D } from './geo.js';

export const TILE = 256;
const URL_TPL = z => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/{x}/{y}.png`;
const MAX_PARALLEL = 6;
const MAX_TILES = 400;                       // garde-fou mémoire (~100 Mo de Float32)

/* ---------- maths de tuilage (pures, testées) ---------- */

export const lon2px = (lon, z) => (lon + 180) / 360 * Math.pow(2, z) * TILE;
export function lat2px(lat, z) {
  const r = Math.max(-85.0511, Math.min(85.0511, lat)) * D2R;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z) * TILE;
}
export const px2lon = (px, z) => px / (Math.pow(2, z) * TILE) * 360 - 180;
export function px2lat(py, z) {
  const a = Math.PI * (1 - 2 * py / (Math.pow(2, z) * TILE));
  return Math.atan(Math.sinh(a)) * R2D;
}
/** mètres au sol par pixel — sert à choisir le zoom */
export const mPerPx = (lat, z) =>
  156543.03392 * Math.cos(lat * D2R) / Math.pow(2, z);

/** zoom pour couvrir un rayon donné à ~20 m/px, borné par le nombre de tuiles */
export function zoomFor(radiusM, lat) {
  let z = Math.round(Math.log2(156543.03392 * Math.cos(lat * D2R) / 20));
  z = Math.max(9, Math.min(14, z));
  // ne pas dépasser ~120 tuiles pour la zone demandée
  while (z > 9 && tileCountFor(radiusM, lat, z) > 120) z--;
  return z;
}
export function tileCountFor(radiusM, lat, z) {
  const span = 2 * radiusM / mPerPx(lat, z) / TILE;
  return Math.ceil(span + 1) ** 2;
}

/** altitude d'un pixel terrain-RGB */
export const decodePx = (r, g, b) => r * 256 + g + b / 256 - 32768;

/* ---------- cache de tuiles ---------- */

const tiles = new Map();          // "z/x/y" -> Float32Array(256²) | Promise | 'fail'
const key = (z, x, y) => `${z}/${x}/${y}`;
let lastError = null;

export const demStats = () => ({ tiles: tiles.size, lastError });
export function clearDem() { tiles.clear(); lastError = null; }

function loadImage(url) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('tuile relief indisponible'));
    im.src = url;
  });
}

let scratch = null;
function decodeImage(im) {
  if (!scratch) {
    scratch = document.createElement('canvas');
    scratch.width = scratch.height = TILE;
  }
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, TILE, TILE);
  ctx.drawImage(im, 0, 0);
  const px = ctx.getImageData(0, 0, TILE, TILE).data;
  const out = new Float32Array(TILE * TILE);
  for (let i = 0; i < out.length; i++) {
    const o = i * 4, e = decodePx(px[o], px[o + 1], px[o + 2]);
    out[i] = !isFinite(e) ? 0 : Math.max(0, e);      // mer & bathymétrie → 0
  }
  return out;
}

async function fetchTile(z, x, y) {
  const url = URL_TPL(z).replace('{x}', x).replace('{y}', y);
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return decodeImage(await loadImage(url)); }
    catch (e) {
      lastError = e;
      if (attempt === 2) return 'fail';
      await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  return 'fail';
}

/** charge les tuiles couvrant un rectangle de pixels ; renvoie le nb d'échecs */
async function ensurePxBox(z, x0, y0, x1, y1, onProgress) {
  const n = Math.pow(2, z), wanted = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor(y1 / TILE); ty++) {
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) {
      const wx = ((tx % n) + n) % n;
      if (ty < 0 || ty >= n) continue;
      const k = key(z, wx, ty);
      if (!tiles.has(k)) wanted.push([wx, ty, k]);
    }
  }
  if (tiles.size + wanted.length > MAX_TILES) tiles.clear();
  let done = 0, failed = 0;
  const total = wanted.length;
  const queue = wanted.slice();
  const worker = async () => {
    for (;;) {
      const job = queue.shift();
      if (!job) return;
      const [tx, ty, k] = job;
      const p = fetchTile(z, tx, ty);
      tiles.set(k, p);
      const r = await p;
      tiles.set(k, r);
      if (r === 'fail') failed++;
      if (onProgress) onProgress(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, queue.length) }, worker));
  // tuiles déjà en vol depuis un appel précédent
  await Promise.all([...tiles.values()].filter(v => v instanceof Promise));
  return { failed, total };
}

/** garantit le relief dans un disque autour d'un centre */
export function ensureCircle(center, radiusM, z, onProgress) {
  const cx = lon2px(center.lng, z), cy = lat2px(center.lat, z);
  const rpx = radiusM / mPerPx(center.lat, z);
  return ensurePxBox(z, cx - rpx, cy - rpx, cx + rpx, cy + rpx, onProgress);
}

/** garantit le relief autour d'une liste de points (route) avec une marge */
export function ensurePoints(pts, padM, z, onProgress) {
  if (!pts.length) return Promise.resolve({ failed: 0, total: 0 });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    const x = lon2px(p.lng, z), y = lat2px(p.lat, z);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const pad = padM / mPerPx(pts[0].lat, z);
  return ensurePxBox(z, x0 - pad, y0 - pad, x1 + pad, y1 + pad, onProgress);
}

/** altitude d'un pixel global entier ; NaN si la tuile manque */
function rawPx(z, gx, gy) {
  const n = Math.pow(2, z);
  const tx = ((Math.floor(gx / TILE) % n) + n) % n, ty = Math.floor(gy / TILE);
  if (ty < 0 || ty >= n) return NaN;
  const t = tiles.get(key(z, tx, ty));
  if (!t || t === 'fail' || t instanceof Promise) return NaN;
  const ix = ((gx % TILE) + TILE) % TILE, iy = ((gy % TILE) + TILE) % TILE;
  return t[(iy | 0) * TILE + (ix | 0)];
}

/** altitude interpolée (m). `fallback` si le relief n'est pas chargé ici. */
export function elevAt(lat, lng, z, fallback = 0) {
  const gx = lon2px(lng, z) - 0.5, gy = lat2px(lat, z) - 0.5;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
  const a = rawPx(z, x0, y0), b = rawPx(z, x0 + 1, y0);
  const c = rawPx(z, x0, y0 + 1), d = rawPx(z, x0 + 1, y0 + 1);
  if (isNaN(a)) return isNaN(b) ? fallback : b;
  if (isNaN(b) || isNaN(c) || isNaN(d)) return a;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** fabrique un échantillonneur synchrone lié à un zoom (à passer au modèle) */
export const samplerAt = (z, fallback = 0) => (lat, lng) => elevAt(lat, lng, z, fallback);

/** altitude minimale du relief chargé dans un disque — borne la portée de plané */
export function groundMinIn(center, radiusM, z) {
  const cx = lon2px(center.lng, z), cy = lat2px(center.lat, z);
  const rpx = radiusM / mPerPx(center.lat, z);
  let min = Infinity;
  const step = Math.max(1, Math.round(rpx / 64));
  for (let y = cy - rpx; y <= cy + rpx; y += step) {
    for (let x = cx - rpx; x <= cx + rpx; x += step) {
      const v = rawPx(z, Math.round(x), Math.round(y));
      if (!isNaN(v) && v < min) min = v;
    }
  }
  return min === Infinity ? 0 : min;
}
