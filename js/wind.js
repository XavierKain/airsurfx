/* wind.js — prévision de vent par spot (Open-Meteo, gratuit, sans clé).
   Chaque corde ayant sa position, la prévision est demandée à l'ancrage et
   l'utilisateur choisit l'échéance : c'est ce qui permet de préparer une
   session sur un spot donné plutôt que de saisir un vent au jugé. */
'use strict';

const API = 'https://api.open-meteo.com/v1/forecast';
const cache = new Map();                 // "lat,lng" -> {at, data}
const TTL = 20 * 60e3;                   // 20 min

const ckey = (lat, lng) => `${lat.toFixed(3)},${lng.toFixed(3)}`;

/** Prévision horaire sur 7 jours à une position.
    Renvoie {tz, elevation, slots:[{iso, t, label, dir, kt, gust}]} — t en ms
    dans le fuseau du spot (l'affichage est donc l'heure locale du spot). */
export async function forecast(lat, lng, { days = 7 } = {}) {
  const k = ckey(lat, lng), hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL) return hit.data;

  const url = `${API}?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}`
    + '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m'
    + `&wind_speed_unit=kn&timezone=auto&forecast_days=${days}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('prévision indisponible (' + r.status + ')');
  const j = await r.json();
  const h = j.hourly;
  if (!h || !h.time) throw new Error('réponse de prévision inattendue');

  const slots = h.time.map((iso, i) => ({
    iso,
    t: Date.parse(iso + 'Z') - (j.utc_offset_seconds || 0) * 1000,   // instant réel
    dir: Math.round(h.wind_direction_10m[i]),
    kt: Math.round(h.wind_speed_10m[i]),
    gust: Math.round(h.wind_gusts_10m[i]),
  })).filter(s => isFinite(s.dir) && isFinite(s.kt));

  const data = { tz: j.timezone, elevation: j.elevation, slots, fetchedAt: Date.now() };
  cache.set(k, { at: Date.now(), data });
  return data;
}

/** index de l'échéance la plus proche d'un instant (défaut : maintenant) */
export function nearestSlot(slots, when = Date.now()) {
  let best = 0, bd = Infinity;
  slots.forEach((s, i) => { const d = Math.abs(s.t - when); if (d < bd) { bd = d; best = i; } });
  return best;
}

const DAYS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
/** libellé d'une échéance dans le fuseau du spot */
export function slotLabel(slot, tz) {
  const d = new Date(slot.t);
  const opt = { timeZone: tz, hour: '2-digit', minute: '2-digit' };
  const hm = new Intl.DateTimeFormat('fr-FR', opt).format(d);
  const wd = new Intl.DateTimeFormat('fr-FR', { timeZone: tz, weekday: 'short', day: 'numeric' })
    .format(d);
  return `${wd} ${hm}`;
}
export { DAYS };

/** altitude du modèle météo au point — sert de repli si le relief ne charge pas */
export async function elevationAt(lat, lng) {
  const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(5)}&longitude=${lng.toFixed(5)}`);
  if (!r.ok) throw new Error('altitude indisponible');
  const j = await r.json();
  return Array.isArray(j.elevation) ? j.elevation[0] : null;
}
