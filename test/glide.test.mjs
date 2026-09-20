/* Cas de validation du brief GlideX §2.6 + invariants du relief.
   node --test test/glide.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { windK, r0ForVector, airPerGround, legMetrics, reachWithTerrain, legClearance }
  from '../js/glide.js';
import { windUnit, dest, distBearing, enu } from '../js/geo.js';

const close = (a, b, tol, what) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} ≈ ${b} (±${tol}) ?`);

test('brief §2.6 — Bandit 16, 10 kt plein cul, cible 500 m sous le vent', () => {
  const w = windK(44, 10);                       // Vx = 44 km/h, vent 10 kt
  close(w.k, 0.4207, 0.001, 'k');
  const dir = 0;                                  // vent de nord → pousse vers le sud
  const u = windUnit(dir);
  const from = { lat: 36.0, lng: -5.6 };
  const to = { lat: dest(from.lat, from.lng, 180, 500)[0], lng: dest(from.lat, from.lng, 180, 500)[1] };
  const m = legMetrics(from, to, { ...w, u, f: 8 });
  close(m.R0, 352, 2, 'R0');
  close(m.dh, 44, 0.5, 'Δh');
  close(m.t, 28.8, 0.3, 'temps de vol');
  close(m.gs * 3.6, 62.5, 1, 'vitesse sol km/h');
  close(m.comp, 5.14, 0.02, 'composante vent (plein arrière)');
});

// Le brief donne « f=9 → arrivée ≈ 663 m » comme 2e cas, mais ce chiffre est
// incohérent avec son propre modèle à Vx=44 km/h : R0=351,9 ⇒ Δh=39,1 ⇒ 660,9 m.
// 663 m correspond à Vx ≈ 37 km/h (chiffre hérité d'un ancien proto). On teste la
// valeur que le modèle impose réellement, et le lien exact entre les deux finesses.
test('brief §2.6 bis — même R0 à f=9 : arrivée à 660,9 m (et non 663)', () => {
  const w = windK(44, 10), u = windUnit(0);
  const from = { lat: 36, lng: -5.6 }, d = dest(36, -5.6, 180, 500);
  const m8 = legMetrics(from, { lat: d[0], lng: d[1] }, { ...w, u, f: 8 });
  const m9 = legMetrics(from, { lat: d[0], lng: d[1] }, { ...w, u, f: 9 });
  close(700 - m9.dh, 660.9, 0.2, 'altitude à l\'arrivée');
  close(m9.dh, m8.dh * 8 / 9, 1e-9, 'Δh ∝ 1/f à R0 constant');
});

test('R0 ne dépend pas de la finesse — clé du calcul à deux finesses', () => {
  const w = windK(44, 14), u = windUnit(210);
  const from = { lat: 45.9, lng: 6.9 }, d = dest(45.9, 6.9, 75, 1800);
  const a = legMetrics(from, { lat: d[0], lng: d[1] }, { ...w, u, f: 6 });
  const b = legMetrics(from, { lat: d[0], lng: d[1] }, { ...w, u, f: 9 });
  close(a.R0, b.R0, 1e-6, 'R0 identique');
  close(a.dh / b.dh, 9 / 6, 1e-9, 'Δh inversement proportionnel à f');
});

test('airPerGround : 1/(1+k) plein vent arrière, 1/(1−k) plein vent de face', () => {
  const k = 0.42;
  close(airPerGround(0, k), 1 / (1 + k), 1e-12, 'vent arrière');
  close(airPerGround(180, k), 1 / (1 - k), 1e-12, 'vent de face');
  close(airPerGround(90, k), 1 / Math.sqrt(1 - k * k), 1e-12, 'travers');
});

test('sans vent, la portée est un cercle de rayon f·Δh', () => {
  const w = windK(44, 0), flat = () => 0;
  const r = reachWithTerrain({ lat: 36, lng: -5.6 },
    { alt0: 300, k: w.k, u: windUnit(270), f: 8, margin: 0, elev: flat,
      windDir: 270, azStep: 10, dStep: 5 });
  for (const s of r.radii) close(s.reach, 2400, 6, `rayon az ${s.az}`);
});

test('sol plat : la portée retrouve le cercle décalé analytique', () => {
  const w = windK(44, 12), u = windUnit(270), flat = () => 0;
  const o = { lat: 36, lng: -5.6 }, alt0 = 400, f = 8;
  const r = reachWithTerrain(o, { alt0, k: w.k, u, f, margin: 0, elev: flat,
    windDir: 270, azStep: 5, dStep: 2 });
  for (const s of r.radii) {
    const p = dest(o.lat, o.lng, s.az, s.reach);
    const { dE, dN } = enu(o, { lat: p[0], lng: p[1] });
    const { R0 } = r0ForVector(dE, dN, w.k, u);
    close(R0 / f, alt0, 3, `Δh consommée à l'az ${s.az}`);   // pile l'altitude dispo
  }
  // extension sous le vent = R0(1+k), contre le vent = R0(1−k)
  const R0 = f * alt0;
  const down = r.radii.find(s => s.az === 90);   // vent de 270° pousse vers 90°
  const up = r.radii.find(s => s.az === 270);
  close(down.reach, R0 * (1 + w.k), 4, 'portée sous le vent');
  close(up.reach, R0 * (1 - w.k), 4, 'portée contre le vent');
});

test('relief : une crête coupe la portée dans sa direction, pas ailleurs', () => {
  const o = { lat: 45.9, lng: 6.9 }, w = windK(44, 0);
  // mur de 600 m à 1 km à l'est
  const elev = (lat, lng) => {
    const { dist, brg } = distBearing(o, { lat, lng });
    const east = Math.abs(((brg - 90 + 540) % 360) - 180) < 20;
    return east && dist > 1000 ? 600 : 0;
  };
  const r = reachWithTerrain(o, { alt0: 500, k: w.k, u: windUnit(0), f: 8, margin: 0,
    elev, windDir: 0, azStep: 5, dStep: 10, maxDist: 8000 });
  const east = r.radii.find(s => s.az === 90), west = r.radii.find(s => s.az === 270);
  assert.ok(east.blocked, 'plein est : bloqué par la crête');
  close(east.reach, 1000, 15, 'portée est arrêtée au pied du mur');
  assert.ok(!west.blocked, 'plein ouest : rien ne bloque');
  close(west.reach, 4000, 12, 'portée ouest = f·Δh');
});

test('legClearance : verdict sur un franchissement de col', () => {
  const a = { lat: 45.90, lng: 6.90 };
  const b = { lat: dest(45.90, 6.90, 90, 3000)[0], lng: dest(45.90, 6.90, 90, 3000)[1] };
  // bosse de 900 m à mi-parcours, arrivée à 400 m
  const elev = (lat, lng) => {
    const d = distBearing(a, { lat, lng }).dist;
    return d > 1300 && d < 1700 ? 900 : (d > 1700 ? 400 : 0);
  };
  const w = windK(44, 0), u = windUnit(0);
  const r = legClearance(a, b, { alt0: 1200, k: w.k, u, f: 8, elev, step: 25 });
  close(r.dh, 3000 / 8, 1, 'Δh sur 3 km à finesse 8');
  close(r.altEnd, 1200 - 375, 1, 'altitude à l\'arrivée');
  // le point critique est le BOUT du plateau (altitude la plus basse encore au-dessus
  // de lui) : d ≈ 1675 m ⇒ alt ≈ 1200 − 1675/8 ≈ 990 m, sol 900 ⇒ marge ≈ 90 m
  assert.ok(r.minAt.d > 1600 && r.minAt.d < 1700, `point critique à ${r.minAt.d} m`);
  close(r.minClear, 1200 - r.minAt.d / 8 - 900, 1, 'marge minimale au col');
  close(r.minClear, 89, 2, 'marge minimale ≈ 89 m');
});
