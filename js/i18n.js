/* i18n.js — français / anglais.

   Le balisage statique porte des attributs `data-i18n*` ; le texte produit par
   le JavaScript passe par t(). Les nombres, dates et points cardinaux suivent
   aussi la langue : « 1,5 km » et « SO » en français, « 1.5 km » et « SW » en
   anglais. */
'use strict';

export const LANGS = ['fr', 'en'];
const LS_LANG = 'airsurfx-lang';

const DICT = {
  fr: {
    'app.tagline': 'Fenêtre de vol & plané',
    'search.ph': 'Chercher un spot…',
    'search.aria': 'Chercher un spot',
    'geo.title': 'Afficher ma position GPS',
    'geo.titleOn': 'Masquer ma position GPS',
    'panel.open': 'Ouvrir le panneau',
    'panel.close': 'Fermer le panneau',

    'ropes.title': 'Cordes',
    'ropes.add': '+ ajouter',
    'ropes.empty': 'Aucune corde. Touche « + ajouter » puis la carte.',
    'ropes.hint': 'Toucher une corde y recentre la carte et bascule tout sur son vent.',
    'ropes.rename': 'Renommer',
    'ropes.delete': 'Supprimer',
    'ropes.show': 'Afficher sur la carte',
    'ropes.hide': 'Masquer sur la carte',
    'ropes.hidden': 'masquée',
    'ropes.default': 'Corde {n}',
    'ropes.confirmDelete': 'Supprimer « {name} » ?',
    'ropes.placeHint': "Touche la carte pour poser l'ancrage",
    'ropes.firstHint': 'Touche la carte pour poser ta première corde',
    'ropes.height': 'h {h}',

    'rope.title': 'Réglages de la corde',
    'rope.length': 'Longueur',
    'rope.pilotHeight': 'Hauteur du pilote',
    'rope.windowPos': 'Position fenêtre',
    'rope.aperture': 'Ouverture de la fenêtre',
    'rope.halfAngle': 'Demi-angle',
    'rope.apertureNote': '45° = quart de cercle (défaut). Réduire pour un terrain obstrué.',
    'rope.pilotGround': 'Pilote au sol à',
    'rope.area': 'Surface fenêtre',
    'rope.anchorAlt': 'Altitude ancrage',
    'rope.anchorAltFmt': '{ground} m · pilote {pilot} m',

    'wind.title': 'Vent',
    'wind.from': "d'où vient le vent",
    'wind.forecast': '🌤 Prévision à ce spot',
    'wind.fetching': 'Récupération de la prévision…',
    'wind.unavailable': 'Prévision indisponible : {err}',
    'wind.forecastAt': 'Prévision {tz}',
    'wind.groundAt': 'sol {alt} m',
    'wind.slotApplied': '{when} · {kt} kt, rafales {gust} kt',
    'wind.fromForecast': 'prévision du {when}',
    'wind.scopeOf': 'de {name}',
    'wind.scopeFree': 'du plané libre',
    'wind.scopeGeneral': 'général',
    'wind.gust': 'raf. {g}',

    'glide.title': 'Plané',
    'glide.enable': 'activer',
    'glide.start': 'Départ',
    'glide.startFree': 'Point libre sur la carte',
    'glide.startFrom': 'Depuis {name}',
    'glide.place': 'placer',
    'glide.move': 'déplacer',
    'glide.heightAgl': 'Hauteur au-dessus du sol',
    'glide.startOnRope': 'Position du pilote sur {name}, à {h} m. La hauteur se règle plus haut.',
    'glide.startNotPlaced': 'Touche « placer » puis la carte.',
    'glide.startInfo': 'sol {ground} m + {agl} m = <b>{alt} m</b>',
    'glide.route': 'Itinéraire',
    'glide.arrival': 'Arrivée',
    'glide.step': 'Étape {n}',
    'glide.addStep': '+ étape',
    'glide.noArrival': "Pas d'arrivée : seule la zone atteignable est affichée.",
    'glide.placeArrival': "Touche la carte pour l'<b>arrivée</b>",
    'glide.placeStep': 'Touche la carte pour une <b>étape</b>',
    'glide.placeStart': 'Touche la carte pour le <b>départ</b>',
    'glide.ptInfo': 'sol {ground} m · arrivée à {alt} m = <b>{clear} m</b> au-dessus',
    'glide.ptUnreached': 'sol {ground} m · <b>{clear} m</b> sous la trajectoire',
    'glide.wing': 'Voile',
    'glide.wingSettings': 'Réglages voile & sécurité',
    'glide.speed': 'Vitesse best glide',
    'glide.fBest': 'Finesse best',
    'glide.fPlan': 'Finesse prudente',
    'glide.margin': 'Marge au sol',
    'glide.wingNote': 'Les finesses sont des <b>estimations</b> (Flare ne publie pas de polaire). À recaler sur tes tracklogs.',
    'glide.terrain': 'Tenir compte du relief',
    'glide.terrainOn': "La zone atteignable s'arrête là où le sol rattrape la trajectoire.",
    'glide.terrainOff': 'Sol plat supposé : la zone est le cercle décalé théorique.',
    'glide.reachDown': 'Portée sous le vent',
    'glide.reachMax': 'Portée maximale',
    'glide.reachMaxFmt': '{d} vers {brg}° {card}',
    'glide.details': 'Détail du trajet',
    'glide.distance': 'Distance',
    'glide.bearing': 'Cap',
    'glide.windComp': 'Composante vent',
    'glide.drop': 'Altitude consommée',
    'glide.clearLabelTerrain': 'Marge mini sur le relief',
    'glide.clearLabelFlat': 'Altitude restante',
    'glide.time': 'Temps / vitesse sol',
    'glide.verdictOk': '✓ Atteignable avec la marge demandée',
    'glide.verdictWarn': '⚠ Seulement au best glide — pas de marge',
    'glide.verdictTerrain': '✕ Le relief coupe la trajectoire',
    'glide.verdictFar': '✕ Hors de portée',
    'glide.verdictWind': '✕ Vent ≥ vitesse air : pas de pénétration',
    'glide.legMargin': 'marge {m} m',
    'glide.legLeft': 'reste {m} m',
    'glide.dropTerrain': '{dh} m (départ {alt} m)',
    'glide.dropFlat': '{dh} m sur {agl} m disponibles',
    'glide.tailwind': '(arrière)',
    'glide.headwind': '(face)',
    'glide.reliefLoading': 'Relief {done}/{total}…',
    'glide.relief': 'Relief…',

    'prof.terrain': 'relief',
    'prof.terrainLong': ' sous la trajectoire',
    'prof.plan': 'finesse prudente',
    'prof.best': 'best glide',
    'prof.planLong': 'plané ',
    'prof.minMargin': 'marge mini {m} m à {d}',

    'share.title': 'Partager & synchroniser',
    'share.copy': '🔗 Copier le lien',
    'share.one': '1 corde',
    'share.oneTitle': 'Partager seulement la corde sélectionnée',
    'share.note': 'Le lien contient tout : aucune app ni compte pour le destinataire.',
    'share.copied': 'Lien copié ✓',
    'share.prompt': 'Copier le lien :',
    'share.noRope': 'Aucune corde sélectionnée',
    'share.received': '<b>{n} corde(s) partagée(s)</b> — ton carnet n\'est pas modifié.',
    'share.adopt': 'Ajouter à mon carnet',
    'share.drop': 'Revenir au mien',

    'sync.title': 'Synchro entre mes appareils',
    'sync.active': 'Synchro active',
    'sync.activeAt': 'Synchro active — {t}',
    'sync.explain': 'Une clé secrète remplace le compte. Active-la ici, puis scanne le QR avec l\'autre appareil.',
    'sync.enable': 'Activer la synchro',
    'sync.now': '↻ Synchroniser',
    'sync.forget': 'Oublier',
    'sync.forgetTitle': 'Oublier la clé sur cet appareil',
    'sync.confirmForget': 'Oublier la clé sur cet appareil ? Le carnet local est conservé.',
    'sync.scan': 'Scanne ce code avec l\'autre appareil',
    'sync.keyFallback': 'Clé en clair (secours)',
    'sync.keyWarn': 'Qui possède cette clé possède le carnet. Ne la publie pas.',
    'sync.running': 'Synchronisation…',
    'sync.upToDate': 'À jour — {n} corde(s)',
    'sync.updated': 'À jour — {n} corde(s), carnet mis à jour',
    'sync.failed': 'Échec : {err}',

    'io.title': 'Sauvegarde fichier',
    'io.export': '⭳ Exporter',
    'io.import': '⭱ Importer',
    'io.exported': '{n} corde(s) exportée(s)',
    'io.merged': 'Fusionné : {before} → {after} corde(s)',
    'io.failed': 'Import impossible : {err}',

    'help.title': 'Aide',
    'help.p1': '<b>Une corde = un spot.</b> Elle porte son ancrage, sa longueur <i>et son vent</i> : deux cordes affichées ensemble peuvent avoir des conditions différentes. L\'œil masque une corde sans la supprimer, utile quand plusieurs se superposent.',
    'help.p2': '<b>Fenêtre de vol</b> : le secteur plein sous le vent de l\'ancrage, là où l\'aile reste en pression. Le cercle pointillé est la portée totale de la corde.',
    'help.p3': '<b>Plané</b> : avec le relief activé, la zone atteignable s\'arrête là où la pente du terrain rattrape la trajectoire. Le profil en bas montre le sol sous la trajectoire.',
    'help.p4': '<b>Poignées sur la carte</b> : <span style="color:var(--signal)">cyan</span> = longueur, <span style="color:var(--wind)">orange</span> = pilote et direction du vent.',
    'help.p5': 'Ne remplace pas le jugement du pilote. Relief ~15 m, vent uniforme supposé, finesses estimées.',
    'credits': 'AirsurfX · satellite Esri · relief Terrarium · vent Open-Meteo · ',
    'credits.source': 'source',
    'lang.label': 'Langue',
    'geo.unavailable': 'Position GPS indisponible pour l\'instant',
    'geo.denied': 'Localisation refusée : autorise-la pour ce site dans les réglages du navigateur',

    'handle.length': 'Longueur de la corde',
    'handle.pilot': 'Position du pilote dans la fenêtre',
    'handle.wind': 'Direction du vent sur ce spot',
    'handle.lengthCap': 'longueur',
    'handle.windCap': 'vent',
  },

  en: {
    'app.tagline': 'Flight window & glide',
    'search.ph': 'Find a spot…',
    'search.aria': 'Find a spot',
    'geo.title': 'Show my GPS position',
    'geo.titleOn': 'Hide my GPS position',
    'panel.open': 'Open panel',
    'panel.close': 'Close panel',

    'ropes.title': 'Lines',
    'ropes.add': '+ add',
    'ropes.empty': 'No line yet. Tap “+ add”, then the map.',
    'ropes.hint': 'Tapping a line recentres the map and switches everything to its wind.',
    'ropes.rename': 'Rename',
    'ropes.delete': 'Delete',
    'ropes.show': 'Show on map',
    'ropes.hide': 'Hide from map',
    'ropes.hidden': 'hidden',
    'ropes.default': 'Line {n}',
    'ropes.confirmDelete': 'Delete “{name}”?',
    'ropes.placeHint': 'Tap the map to drop the anchor',
    'ropes.firstHint': 'Tap the map to drop your first line',
    'ropes.height': 'h {h}',

    'rope.title': 'Line settings',
    'rope.length': 'Length',
    'rope.pilotHeight': 'Pilot height',
    'rope.windowPos': 'Window position',
    'rope.aperture': 'Window aperture',
    'rope.halfAngle': 'Half-angle',
    'rope.apertureNote': '45° = quarter circle (default). Narrow it for obstructed ground.',
    'rope.pilotGround': 'Pilot ground distance',
    'rope.area': 'Window area',
    'rope.anchorAlt': 'Anchor altitude',
    'rope.anchorAltFmt': '{ground} m · pilot {pilot} m',

    'wind.title': 'Wind',
    'wind.from': 'direction the wind comes from',
    'wind.forecast': '🌤 Forecast at this spot',
    'wind.fetching': 'Fetching forecast…',
    'wind.unavailable': 'Forecast unavailable: {err}',
    'wind.forecastAt': 'Forecast {tz}',
    'wind.groundAt': 'ground {alt} m',
    'wind.slotApplied': '{when} · {kt} kt, gusts {gust} kt',
    'wind.fromForecast': 'forecast for {when}',
    'wind.scopeOf': 'of {name}',
    'wind.scopeFree': 'of the free glide',
    'wind.scopeGeneral': 'general',
    'wind.gust': 'gust {g}',

    'glide.title': 'Glide',
    'glide.enable': 'enable',
    'glide.start': 'Start',
    'glide.startFree': 'Free point on the map',
    'glide.startFrom': 'From {name}',
    'glide.place': 'place',
    'glide.move': 'move',
    'glide.heightAgl': 'Height above ground',
    'glide.startOnRope': 'Pilot position on {name}, at {h} m. Set the height above.',
    'glide.startNotPlaced': 'Tap “place”, then the map.',
    'glide.startInfo': 'ground {ground} m + {agl} m = <b>{alt} m</b>',
    'glide.route': 'Route',
    'glide.arrival': 'Arrival',
    'glide.step': 'Waypoint {n}',
    'glide.addStep': '+ waypoint',
    'glide.noArrival': 'No arrival set — only the reachable area is shown.',
    'glide.placeArrival': 'Tap the map for the <b>arrival</b>',
    'glide.placeStep': 'Tap the map for a <b>waypoint</b>',
    'glide.placeStart': 'Tap the map for the <b>start</b>',
    'glide.ptInfo': 'ground {ground} m · arriving at {alt} m = <b>{clear} m</b> above',
    'glide.ptUnreached': 'ground {ground} m · <b>{clear} m</b> below the glide path',
    'glide.wing': 'Wing',
    'glide.wingSettings': 'Wing & safety settings',
    'glide.speed': 'Best glide speed',
    'glide.fBest': 'Best glide ratio',
    'glide.fPlan': 'Conservative ratio',
    'glide.margin': 'Ground margin',
    'glide.wingNote': 'Glide ratios are <b>estimates</b> (Flare publishes no polar). Recalibrate from your tracklogs.',
    'glide.terrain': 'Account for terrain',
    'glide.terrainOn': 'The reachable area stops where the ground catches the glide path.',
    'glide.terrainOff': 'Flat ground assumed: the area is the theoretical offset circle.',
    'glide.reachDown': 'Downwind reach',
    'glide.reachMax': 'Maximum reach',
    'glide.reachMaxFmt': '{d} toward {brg}° {card}',
    'glide.details': 'Route detail',
    'glide.distance': 'Distance',
    'glide.bearing': 'Bearing',
    'glide.windComp': 'Wind component',
    'glide.drop': 'Altitude used',
    'glide.clearLabelTerrain': 'Min terrain clearance',
    'glide.clearLabelFlat': 'Altitude left',
    'glide.time': 'Time / ground speed',
    'glide.verdictOk': '✓ Reachable with the requested margin',
    'glide.verdictWarn': '⚠ Only at best glide — no margin',
    'glide.verdictTerrain': '✕ Terrain cuts the glide path',
    'glide.verdictFar': '✕ Out of reach',
    'glide.verdictWind': '✕ Wind ≥ airspeed: no penetration',
    'glide.legMargin': 'margin {m} m',
    'glide.legLeft': '{m} m left',
    'glide.dropTerrain': '{dh} m (from {alt} m)',
    'glide.dropFlat': '{dh} m out of {agl} m available',
    'glide.tailwind': '(tailwind)',
    'glide.headwind': '(headwind)',
    'glide.reliefLoading': 'Terrain {done}/{total}…',
    'glide.relief': 'Terrain…',

    'prof.terrain': 'terrain',
    'prof.terrainLong': ' under the path',
    'prof.plan': 'conservative ratio',
    'prof.best': 'best glide',
    'prof.planLong': 'glide ',
    'prof.minMargin': 'min margin {m} m at {d}',

    'share.title': 'Share & sync',
    'share.copy': '🔗 Copy link',
    'share.one': '1 line',
    'share.oneTitle': 'Share only the selected line',
    'share.note': 'The link carries everything: no app, no account for the recipient.',
    'share.copied': 'Link copied ✓',
    'share.prompt': 'Copy the link:',
    'share.noRope': 'No line selected',
    'share.received': '<b>{n} shared line(s)</b> — your own book is untouched.',
    'share.adopt': 'Add to my book',
    'share.drop': 'Back to mine',

    'sync.title': 'Sync across my devices',
    'sync.active': 'Sync on',
    'sync.activeAt': 'Sync on — {t}',
    'sync.explain': 'A secret key replaces the account. Turn it on here, then scan the QR with the other device.',
    'sync.enable': 'Turn on sync',
    'sync.now': '↻ Sync now',
    'sync.forget': 'Forget',
    'sync.forgetTitle': 'Forget the key on this device',
    'sync.confirmForget': 'Forget the key on this device? The local book is kept.',
    'sync.scan': 'Scan this code with the other device',
    'sync.keyFallback': 'Key in clear (fallback)',
    'sync.keyWarn': 'Whoever holds this key holds the book. Do not publish it.',
    'sync.running': 'Syncing…',
    'sync.upToDate': 'Up to date — {n} line(s)',
    'sync.updated': 'Up to date — {n} line(s), book updated',
    'sync.failed': 'Failed: {err}',

    'io.title': 'File backup',
    'io.export': '⭳ Export',
    'io.import': '⭱ Import',
    'io.exported': '{n} line(s) exported',
    'io.merged': 'Merged: {before} → {after} line(s)',
    'io.failed': 'Import failed: {err}',

    'help.title': 'Help',
    'help.p1': '<b>One line = one spot.</b> It carries its anchor, its length <i>and its wind</i>: two lines shown together can have different conditions. The eye hides a line without deleting it — handy when several overlap.',
    'help.p2': '<b>Flight window</b>: the filled sector downwind of the anchor, where the wing stays loaded. The dashed circle is the line’s full reach.',
    'help.p3': '<b>Glide</b>: with terrain on, the reachable area stops where the slope catches the glide path. The profile at the bottom shows the ground under the route.',
    'help.p4': '<b>Map handles</b>: <span style="color:var(--signal)">cyan</span> = length, <span style="color:var(--wind)">orange</span> = pilot and wind direction.',
    'help.p5': 'No substitute for pilot judgement. Terrain ~15 m, uniform wind assumed, glide ratios estimated.',
    'credits': 'AirsurfX · Esri imagery · Terrarium terrain · Open-Meteo wind · ',
    'credits.source': 'source',
    'lang.label': 'Language',
    'geo.unavailable': 'GPS position unavailable for now',
    'geo.denied': 'Location denied: allow it for this site in your browser settings',

    'handle.length': 'Line length',
    'handle.pilot': 'Pilot position in the window',
    'handle.wind': 'Wind direction at this spot',
    'handle.lengthCap': 'length',
    'handle.windCap': 'wind',
  },
};

const CARDS = {
  fr: ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSO','SO','OSO','O','ONO','NO','NNO'],
  en: ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'],
};

function detect() {
  try {
    const saved = localStorage.getItem(LS_LANG);
    if (LANGS.includes(saved)) return saved;
  } catch { /* stockage indisponible */ }
  const nav = (navigator.languages || [navigator.language || 'fr'])[0] || 'fr';
  return nav.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export let lang = detect();
export const locale = () => (lang === 'fr' ? 'fr-FR' : 'en-GB');
export const cardinals = () => CARDS[lang];
export const decimalSep = () => (lang === 'fr' ? ',' : '.');

/** traduction avec substitution de {variables} ; la clé sert de repli visible */
export function t(key, vars) {
  let s = DICT[lang][key] ?? DICT.fr[key] ?? key;
  if (vars) for (const k in vars) s = s.replaceAll('{' + k + '}', vars[k]);
  return s;
}

export function setLang(l, onChange) {
  if (!LANGS.includes(l) || l === lang) return;
  lang = l;
  try { localStorage.setItem(LS_LANG, l); } catch { /* stockage indisponible */ }
  document.documentElement.lang = l;
  applyStatic();
  if (onChange) onChange();
}

/** applique les traductions au balisage statique */
export function applyStatic(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
  root.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  root.querySelectorAll('[data-i18n-aria]').forEach(el => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  document.documentElement.lang = lang;
}
