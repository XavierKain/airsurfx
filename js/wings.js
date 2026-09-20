/* wings.js — base de voiles.
   f = finesse air au best glide, v = vitesse best glide (km/h).

   ⚠ Ces valeurs sont des ESTIMATIONS, pas des données constructeur : Flare ne
   publie aucune polaire chiffrée (le FLARE System laisse régler l'angle
   d'attaque, donc pas de valeur unique). Dérivées des allongements publiés et
   de retours pilotes. `src` documente le niveau de confiance. */
'use strict';

export const WINGS = {
  flare_bandit: {
    name: 'Flare Bandit', src: 'estimation',
    sizes: { '10': { f: 7.0, v: 46 }, '13': { f: 7.5, v: 45 }, '16': { f: 8.0, v: 50 },
             '19': { f: 8.3, v: 43 }, '22': { f: 8.5, v: 42 } },
  },
  flare_moustache2: {
    name: 'Flare Moustache 2', src: 'estimation',
    sizes: { '13': { f: 6.5, v: 45 }, '15': { f: 6.8, v: 44 }, '18': { f: 7.2, v: 43 },
             '22': { f: 7.6, v: 41 }, '26': { f: 7.9, v: 39 } },
  },
  flare_moustache: {
    name: 'Flare Moustache 1', src: 'estimation',
    sizes: { '15': { f: 6.4, v: 44 }, '18': { f: 6.5, v: 43 } },
  },
  paraglider_b: {
    name: 'Parapente B (ordre de grandeur)', src: 'ordre de grandeur',
    sizes: { 'S': { f: 9.0, v: 38 }, 'M': { f: 9.2, v: 38 }, 'L': { f: 9.3, v: 39 } },
  },
  custom: { name: 'Personnalisé', src: 'saisie libre', sizes: { '—': { f: 8.0, v: 44 } } },
};

/** finesse prudente par défaut : 80 % du best glide, arrondie au dixième */
export const cautious = f => Math.max(2, Math.round(f * 0.8 * 10) / 10);

export function wingOf(key, size) {
  const w = WINGS[key] || WINGS.flare_bandit;
  return w.sizes[size] || w.sizes[Object.keys(w.sizes)[0]];
}
