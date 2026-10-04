/* locate.js — position GPS en temps réel, activable et désactivable.

   Sert surtout à poser un ancrage au bon endroit sur le terrain : on voit où
   l'on est pendant qu'on place la corde. La carte n'est recentrée qu'au premier
   point reçu ; ensuite elle reste où l'utilisateur l'a mise, sinon chaque mise
   à jour GPS ramènerait la vue sous ses doigts pendant qu'il vise. */
'use strict';

import { map } from './map.js';

let watchId = null;
let centered = false;
let dot = null, halo = null;

const dotIcon = acc => L.divIcon({
  className: 'gps-dot', iconSize: [22, 22], iconAnchor: [11, 11],
  html: '<i></i>' + (acc != null ? `<div class="gps-acc">± ${Math.round(acc)} m</div>` : ''),
});

export const isOn = () => watchId !== null;
export const hasFix = () => dot !== null;
let onFix = () => {};

function draw(p) {
  const ll = [p.coords.latitude, p.coords.longitude], acc = p.coords.accuracy;
  if (!dot) {
    // non interactifs : un toucher sur le point doit atteindre la carte, pour
    // pouvoir poser un ancrage exactement sur sa propre position
    halo = L.circle(ll, { radius: acc, color: '#4a9eff', weight: 1, opacity: .5,
      fillColor: '#4a9eff', fillOpacity: .12, interactive: false }).addTo(map);
    dot = L.marker(ll, { icon: dotIcon(acc), interactive: false, keyboard: false,
      zIndexOffset: 300 }).addTo(map);
    dot._acc = Math.round(acc);
    onFix();
  } else {
    halo.setLatLng(ll).setRadius(acc);
    dot.setLatLng(ll);
    if (dot._acc !== Math.round(acc)) { dot.setIcon(dotIcon(acc)); dot._acc = Math.round(acc); }
  }
  if (!centered) {
    centered = true;
    map.setView(ll, Math.max(map.getZoom(), 17));
  }
}

function clear() {
  if (dot) { map.removeLayer(dot); map.removeLayer(halo); }
  dot = halo = null;
}

/** onState(on) : bouton à mettre à jour ; onError(code) : 'denied' | 'unavailable' ;
    fix() : premier point reçu */
export function start(onState, onError, fix = () => {}) {
  onFix = fix;
  if (isOn()) return;
  if (!navigator.geolocation) { onError('unavailable'); return; }
  centered = false;
  watchId = navigator.geolocation.watchPosition(draw, e => {
    // Refus : inutile d'insister. Signal perdu ou délai dépassé : le suivi
    // continue et reprendra seul au prochain point.
    if (e.code === e.PERMISSION_DENIED) { stop(onState); onError('denied'); }
    else if (!dot) onError('unavailable');
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  onState(true);
}

export function stop(onState) {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  clear();
  onState(false);
}
