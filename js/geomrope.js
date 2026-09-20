/* geomrope.js — géométrie d'une corde : fenêtre de vol et position du pilote.
   Chaque corde utilise SON vent : c'est ce qui permet d'afficher côte à côte
   deux spots dans des conditions différentes. */
'use strict';

import { dest, norm360, distBearing } from './geo.js';

/** cercle de portée, arc de la fenêtre, point d'étiquette */
export function ropeGeom(r) {
  const down = norm360(r.wind.dir + 180), s = r.sector;
  const circle = [], arc = [[r.lat, r.lng]];
  for (let a = 0; a < 360; a += 4) circle.push(dest(r.lat, r.lng, a, r.len));
  for (let a = -s; a <= s; a += 3) arc.push(dest(r.lat, r.lng, down + a, r.len));
  arc.push([r.lat, r.lng]);
  // L'étiquette est posée SUR l'ancrage et décalée en pixels par le CSS : à
  // une position géographique, elle percutait les poignées dès que la corde
  // devenait petite à l'écran.
  return { circle, arc, down, mid: [r.lat, r.lng] };
}

/** position du pilote : corde tendue, hauteur h ⇒ distance horizontale √(L²−h²),
    au cap « sous le vent + position dans la fenêtre » */
export function ropePilot(r) {
  const h = Math.max(0, Math.min(r.len, r.h || 0));
  const pos = Math.max(-r.sector, Math.min(r.sector, r.pos || 0));
  const rh = Math.sqrt(Math.max(0, r.len * r.len - h * h));
  const brg = norm360(r.wind.dir + 180 + pos);
  const p = dest(r.lat, r.lng, brg, rh);
  return { h, pos, rh, brg, ll: p, pt: { lat: p[0], lng: p[1] } };
}

/** angle et distance d'un point par rapport à l'ancrage, exprimés dans la fenêtre */
export function toWindow(r, latlng) {
  const { dist, brg } = distBearing(r, latlng);
  const down = norm360(r.wind.dir + 180);
  return { dist, offset: ((brg - down + 540) % 360) - 180 };
}

/** surface de la fenêtre de vol (secteur de demi-angle `sector`) */
export const windowArea = r => Math.PI * r.len * r.len * (r.sector / 180);
