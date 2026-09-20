/* glide.js — modèle de plané « cercle décalé », pur et testable.
   Référence : brief GlideX §2. Aucune dépendance au DOM ni à Leaflet.

   Hypothèses : vitesse air constante Vx (best glide), taux de chute Vx/f,
   vent uniforme. Ce module fournit en plus la portée AVEC relief, qui est
   la seule chose qui manquait à GlideX : jusqu'où on va réellement quand le
   sol monte entre le départ et l'arrivée. */
'use strict';

import { D2R, norm360, windUnit, enu, dest, distBearing } from './geo.js';

export const KT2MS = 0.514444;
export const K_MAX = 0.985;          // plafond de k : au-delà, modèle non borné

/** rapport vent / vitesse air. `over` = vent ≥ vitesse air (pénétration impossible) */
export function windK(vxKmh, windKt) {
  const Vx = vxKmh / 3.6, W = windKt * KT2MS;
  return { Vx, W, k: Math.min(K_MAX, Vx > 0 ? W / Vx : K_MAX), over: W >= Vx && Vx > 0 };
}

/** distance air R0 nécessaire pour un déplacement sol (dE, dN) — brief §2.4 */
export function r0ForVector(dE, dN, k, u) {
  const pu = dE * u[0] + dN * u[1];          // projection sur l'axe du vent (+ = sous le vent)
  const D = Math.hypot(dE, dN);
  if (D === 0) return { R0: 0, D: 0, pu: 0 };
  const k2 = k * k;
  const R0 = (Math.sqrt(k2 * pu * pu + (1 - k2) * D * D) - k * pu) / (1 - k2);
  return { R0, D, pu };
}

/** coefficient air/sol pour un cap donné : R0 = coef · distance sol.
    alphaDeg = écart entre le cap sol et la direction vers laquelle pousse le vent. */
export function airPerGround(alphaDeg, k) {
  const c = Math.cos(alphaDeg * D2R), k2 = k * k;
  return (Math.sqrt(k2 * c * c + (1 - k2)) - k * c) / (1 - k2);
}

/** métriques d'un segment a→b. f = finesse air. Renvoie tout le brief §2.4. */
export function legMetrics(a, b, { k, Vx, W, u, f }) {
  const { dE, dN } = enu(a, b);
  const { R0, D, pu } = r0ForVector(dE, dN, k, u);
  const t = Vx > 0 ? R0 / Vx : 0;
  return {
    D, R0,
    dh: R0 / f,                                  // altitude consommée
    t,
    gs: t > 0 ? D / t : 0,                       // vitesse sol moyenne (m/s)
    glideGround: R0 / f > 0 ? D / (R0 / f) : Infinity,
    comp: (D > 0 ? pu / D : 0) * W,              // composante vent sur le leg (m/s)
    brg: distBearing(a, b).brg,
  };
}

/** empreinte atteignable sol plat : cercle de rayon R0 décalé de R0·k sous le vent */
export function footprintPoly(from, R0, k, u, step = 5) {
  const cx = R0 * k * u[0], cy = R0 * k * u[1], pts = [];
  for (let a = 0; a < 360; a += step) {
    const dE = cx + R0 * Math.sin(a * D2R), dN = cy + R0 * Math.cos(a * D2R);
    pts.push([from.lat + dN / 111320, from.lng + dE / (111320 * Math.cos(from.lat * D2R))]);
  }
  return pts;
}

/* ---------- portée avec relief ---------- */

/** Profil du sol sous un segment a→b, échantillonné tous les `step` m.
    `elev(lat,lng)` doit être synchrone (relief déjà chargé). */
export function groundProfile(a, b, elev, step = 25) {
  const { dist, brg } = distBearing(a, b);
  const n = Math.max(1, Math.ceil(dist / step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const d = dist * i / n, [lat, lng] = i === 0 ? [a.lat, a.lng] : dest(a.lat, a.lng, brg, d);
    out.push({ d, lat, lng, ground: elev(lat, lng) });
  }
  return { dist, brg, pts: out };
}

/** Un segment franchit-il le relief ?
    alt0 = altitude absolue au départ (m), altEnd imposée par le plané.
    Renvoie la marge minimale sur tout le segment et où elle se produit. */
export function legClearance(a, b, opt) {
  const { k, u, f, elev, step = 25 } = opt;
  const prof = groundProfile(a, b, elev, step);
  const { dE, dN } = enu(a, b);
  const { R0: R0tot, D } = r0ForVector(dE, dN, k, u);
  const dhTot = R0tot / f;
  let min = Infinity, at = null;
  for (const p of prof.pts) {
    const frac = D > 0 ? p.d / D : 0;               // R0 croît linéairement le long du cap
    const alt = opt.alt0 - dhTot * frac;
    const c = alt - p.ground;
    if (c < min) { min = c; at = p; }
    p.alt = alt; p.clear = c;
  }
  return { prof, dist: prof.dist, brg: prof.brg, R0: R0tot, dh: dhTot,
           altEnd: opt.alt0 - dhTot, minClear: min, minAt: at };
}

/** Portée réelle par azimut : on avance tant que l'altitude restante domine le sol
    d'au moins `margin`. Renvoie un polygone (étoilé) + la distance par azimut.

    Le rayon est borné par `maxDist` ; sur sol plat le résultat redonne exactement
    le cercle décalé du modèle analytique (vérifié en test). */
export function reachWithTerrain(origin, opt) {
  const { alt0, k, u, f, margin = 0, elev, groundMin = 0,
          azStep = 2, dStep = 25, maxDist = 20000 } = opt;
  const toward = norm360(opt.windDir + 180);
  const poly = [], radii = [];
  // borne supérieure : même en visant le point le plus bas du relief chargé, on ne
  // peut pas dépasser (alt0 − solMin − marge) / pente. Évite de marcher pour rien.
  const budget = Math.max(0, alt0 - groundMin - margin);
  for (let az = 0; az < 360; az += azStep) {
    const coef = airPerGround(az - toward, k);     // R0 = coef · d
    const dhPerM = coef / f;                       // altitude perdue par mètre sol
    let reach = 0, blocked = false;
    const lim = Math.min(maxDist, dhPerM > 0 ? budget / dhPerM : maxDist);
    for (let d = dStep; d <= lim + dStep; d += dStep) {
      const dd = Math.min(d, lim);
      const [lat, lng] = dest(origin.lat, origin.lng, az, dd);
      const alt = alt0 - dhPerM * dd;
      if (alt - elev(lat, lng) < margin) { blocked = true; break; }
      reach = dd;
      if (dd >= lim) break;
    }
    radii.push({ az, reach, blocked, flat: lim });
    poly.push(dest(origin.lat, origin.lng, az, reach));
  }
  return { poly, radii };
}
