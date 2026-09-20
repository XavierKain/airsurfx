/* geo.js — géométrie sphérique et formats.
   Convention vent : direction de PROVENANCE en degrés vrais (météo).
   « toward » = direction vers laquelle le vent pousse = provenance + 180. */
'use strict';

import { cardinals, decimalSep, locale } from './i18n.js';

export const R_EARTH = 6371000;
export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;

export const norm360 = d => ((d % 360) + 360) % 360;
/** écart signé (-180, 180] entre un cap et une référence */
export const angleDiff = (brg, ref) => ((brg - ref + 540) % 360) - 180;

/** point cardinal dans la langue courante (SO en français, SW en anglais) */
export const cardinal = deg => cardinals()[Math.round(norm360(deg) / 22.5) % 16];

/** point à la distance d (m) et au cap brg (°) depuis lat/lng */
export function dest(lat, lng, brg, d) {
  const dr = d / R_EARTH, th = brg * D2R, p1 = lat * D2R, l1 = lng * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(dr) + Math.cos(p1) * Math.sin(dr) * Math.cos(th));
  const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(dr) * Math.cos(p1),
                             Math.cos(dr) - Math.sin(p1) * Math.sin(p2));
  return [p2 * R2D, l2 * R2D];
}

/** distance (m) et cap (°) de a vers b — a et b : {lat, lng} */
export function distBearing(a, b) {
  const p1 = a.lat * D2R, p2 = b.lat * D2R;
  const dp = (b.lat - a.lat) * D2R, dl = (b.lng - a.lng) * D2R;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const dist = 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return { dist, brg: norm360(Math.atan2(y, x) * R2D) };
}

/** repère local plat Est/Nord en mètres (exact à l'échelle du km) */
export function enu(from, to) {
  return { dE: (to.lng - from.lng) * 111320 * Math.cos(from.lat * D2R),
           dN: (to.lat - from.lat) * 111320 };
}
export function offsetLL(from, dE, dN) {
  return [from.lat + dN / 111320, from.lng + dE / (111320 * Math.cos(from.lat * D2R))];
}

/** vecteur unitaire (Est, Nord) vers lequel souffle un vent de provenance `dir` */
export function windUnit(dir) {
  const t = norm360(dir + 180) * D2R;
  return [Math.sin(t), Math.cos(t)];
}

const dec = s => s.replace('.', decimalSep());
export const fmtM = m => m >= 1000
  ? dec((m / 1000).toFixed(2).replace(/\.?0+$/, '')) + ' km'
  : Math.round(m) + ' m';
export const fmtArea = m2 => m2 >= 10000
  ? dec((m2 / 10000).toFixed(2)) + ' ha'
  : Math.round(m2).toLocaleString(locale()) + ' m²';
export const esc = s => String(s).replace(/[&<>"']/g,
  c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
