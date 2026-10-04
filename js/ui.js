/* ui.js — panneau, lectures et contrôles. Une seule page : la corde
   sélectionnée et le plané cohabitent dans la même colonne. */
'use strict';

import { norm360, cardinal, fmtM, fmtArea, esc, D2R, R2D } from './geo.js';
import { ropePilot, windowArea } from './geomrope.js';
import { WINGS } from './wings.js';
import { state, selRope, glideRope, ropeName, windContext, setActiveWind, applyWing,
         selectRope, removeRope, touch, save, encodeShare, snapshot,
         mergeDocs, applyMerged, normRope, routePoints, removeRoutePoint } from './store.js';
import { forecast, nearestSlot, slotLabel } from './wind.js';
import * as sync from './sync.js';
import { toSvg } from './qr.js';
import { map, drawRopes, drawHandles, applySelectionStyles, scheduleGlide, flyToRope,
         arm, disarm, SEG, fitAll } from './map.js';
import * as dem from './dem.js';
import { bus } from './bus.js';
import * as locate from './locate.js';
import { t, lang, setLang, applyStatic, LANGS } from './i18n.js';

const $ = id => document.getElementById(id);
// `display = ''` retire le style en ligne et laisse la feuille de style décider :
// bon pour ce qui est masqué en ligne. Pour ce que le CSS masque par défaut
// (#searchRes), il faut imposer une valeur.
const show = (el, on) => { el.style.display = on ? '' : 'none'; };
const showBlock = (el, on) => { el.style.display = on ? 'block' : 'none'; };
const m = v => Math.round(v) + ' m';

/* ---------- cadran de vent ---------- */

const compass = $('compass');
function drawCompass() {
  const { wind } = windContext(), c = 56, r = 48, w = wind.dir;
  const P = (deg, rad) => ({ x: c + rad * Math.sin(deg * D2R), y: c - rad * Math.cos(deg * D2R) });
  let ticks = '';
  for (let a = 0; a < 360; a += 30) {
    const big = a % 90 === 0, o = P(a, r), i = P(a, r - (big ? 9 : 5));
    ticks += `<line x1="${o.x}" y1="${o.y}" x2="${i.x}" y2="${i.y}" stroke="${big ? '#7f958d' : '#42544d'}" stroke-width="${big ? 2 : 1}"/>`;
  }
  const tail = P(w, r - 11), tip = P(w + 180, r - 11);
  const head = ang => ({ x: tip.x + 9 * Math.sin(ang * D2R), y: tip.y - 9 * Math.cos(ang * D2R) });
  const a1 = norm360(w + 180), h1 = head(a1 + 150), h2 = head(a1 - 150);
  const W = lang === 'fr' ? 'O' : 'W';
  compass.innerHTML =
    `<circle cx="${c}" cy="${c}" r="${r}" fill="#0e1a16" stroke="#1e332d" stroke-width="2"/>${ticks}`
    + `<text x="${c}" y="${c - r + 19}" text-anchor="middle" class="card-n">N</text>`
    + `<text x="${c + r - 16}" y="${c + 4}" text-anchor="middle">E</text>`
    + `<text x="${c}" y="${c + r - 11}" text-anchor="middle">S</text>`
    + `<text x="${c - r + 16}" y="${c + 4}" text-anchor="middle">${W}</text>`
    + `<line x1="${tail.x}" y1="${tail.y}" x2="${tip.x}" y2="${tip.y}" stroke="#f2a23d" stroke-width="3" stroke-linecap="round"/>`
    + `<polyline points="${h1.x},${h1.y} ${tip.x},${tip.y} ${h2.x},${h2.y}" fill="none" stroke="#f2a23d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<circle cx="${tail.x}" cy="${tail.y}" r="4" fill="#f2a23d"/>`;
}

let dragging = false;
function compassPick(ev) {
  const b = compass.getBoundingClientRect();
  const x = ev.clientX - b.left - b.width / 2, y = ev.clientY - b.top - b.height / 2;
  if (x === 0 && y === 0) return;
  setActiveWind(norm360(Math.atan2(x, -y) * R2D), null);
  renderWind(); drawRopes(); drawHandles(); scheduleGlide();
}
compass.addEventListener('pointerdown', ev => {
  dragging = true; compass.setPointerCapture(ev.pointerId); compassPick(ev);
});
compass.addEventListener('pointermove', ev => { if (dragging) compassPick(ev); });
compass.addEventListener('pointerup', () => {
  if (!dragging) return;
  dragging = false; save(); renderRopeList(); renderGrip();
});

/* ---------- vent ---------- */

export function renderWind() {
  const { wind, rope } = windContext();
  $('windScope').textContent = rope ? t('wind.scopeOf', { name: ropeName(rope) })
    : state.glide.on ? t('wind.scopeFree') : t('wind.scopeGeneral');
  $('windBig').textContent = `${wind.dir}° · ${cardinal(wind.dir)} · ${wind.kt} kt`;
  $('windDir').value = wind.dir;
  $('windKt').value = wind.kt;
  const msg = $('fcMsg');
  if (wind.src === 'forecast' && wind.at && !msg._live) {
    msg.className = 'msg';
    msg.textContent = t('wind.fromForecast', {
      when: new Date(wind.at).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB',
        { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    });
  }
  drawCompass();
}
$('windDir').addEventListener('input', e => {
  const v = +e.target.value;
  if (!Number.isFinite(v)) return;
  setActiveWind(v, null); renderWind(); drawRopes(); drawHandles(); scheduleGlide(); save();
});
$('windKt').addEventListener('input', e => {
  const v = +e.target.value;
  if (!Number.isFinite(v)) return;
  setActiveWind(null, v); renderWind(); scheduleGlide(); renderRopeList(); save();
});

/* prévision Open-Meteo à la position concernée, avec choix de l'échéance */
let fcData = null;
$('btnForecast').addEventListener('click', async () => {
  const { rope } = windContext();
  const at = rope || glideRope() || state.glide.from || state.ropes[0]
    || { lat: map.getCenter().lat, lng: map.getCenter().lng };
  const msg = $('fcMsg');
  msg._live = true;
  msg.className = 'msg'; msg.textContent = t('wind.fetching');
  try {
    fcData = await forecast(at.lat, at.lng);
    const sel = $('fcSel');
    sel.innerHTML = fcData.slots.map((s, i) =>
      `<option value="${i}">${slotLabel(s, fcData.tz)} — ${s.kt} kt ${s.dir}° ${cardinal(s.dir)}`
      + (s.gust >= s.kt + 5 ? ` (${t('wind.gust', { g: s.gust })})` : '') + '</option>').join('');
    const i = nearestSlot(fcData.slots);
    sel.value = i;
    show(sel, true);
    applySlot(i);
    msg.className = 'msg ok';
    msg.textContent = t('wind.forecastAt', { tz: fcData.tz })
      + (fcData.elevation != null ? ' · ' + t('wind.groundAt', { alt: Math.round(fcData.elevation) }) : '');
  } catch (e) {
    msg.className = 'msg err';
    msg.textContent = t('wind.unavailable', { err: e.message });
  }
});
function applySlot(i) {
  const s = fcData?.slots[i];
  if (!s) return;
  setActiveWind(s.dir, s.kt, 'forecast', s.t);
  renderWind(); renderRopeList(); drawRopes(); drawHandles(); scheduleGlide(); save();
  const msg = $('fcMsg');
  msg._live = true;
  msg.className = 'msg ok';
  msg.textContent = t('wind.slotApplied', { when: slotLabel(s, fcData.tz), kt: s.kt, gust: s.gust });
}
$('fcSel').addEventListener('change', e => applySlot(+e.target.value));

/* ---------- liste des cordes ---------- */

const windChip = w => `<span class="wchip"><svg width="11" height="11" viewBox="0 0 11 11">`
  + `<g transform="rotate(${(w.dir + 180) % 360} 5.5 5.5)"><path d="M5.5 1 L5.5 10 M5.5 10 L3 7 M5.5 10 L8 7" `
  + `stroke="#f2a23d" stroke-width="1.6" fill="none" stroke-linecap="round"/></g></svg>`
  + `${w.dir}° ${w.kt} kt</span>`;

const EYE_ON = '<svg width="15" height="15" viewBox="0 0 16 16"><path d="M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
const EYE_OFF = '<svg width="15" height="15" viewBox="0 0 16 16"><path d="M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2 14 L14 2" stroke="currentColor" stroke-width="1.6"/></svg>';

export function renderRopeList() {
  const list = $('ropeList');
  list.innerHTML = '';
  if (!state.ropes.length) {
    list.innerHTML = `<div class="rope-empty">${esc(t('ropes.empty'))}</div>`;
    $('ropeHint').textContent = '';
    return;
  }
  state.ropes.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'rope-row' + (r.id === state.sel ? ' sel' : '') + (r.hidden ? ' off' : '');
    row.innerHTML = `<span class="dot"></span><div class="main">`
      + `<div class="nm">${esc(ropeName(r, i))}${r.hidden ? ` <span class="sub">(${esc(t('ropes.hidden'))})</span>` : ''}</div>`
      + `<div class="meta">${fmtM(r.len)}${r.h ? ' · ' + t('ropes.height', { h: Math.round(r.h) }) : ''} ${windChip(r.wind)}</div>`
      + `</div>`
      + `<button class="ghost eye" title="${esc(t(r.hidden ? 'ropes.show' : 'ropes.hide'))}">${r.hidden ? EYE_OFF : EYE_ON}</button>`
      + `<button class="ghost edit" title="${esc(t('ropes.rename'))}">✎</button>`
      + `<button class="ghost del" title="${esc(t('ropes.delete'))}">✕</button>`;
    row.addEventListener('click', e => {
      if (e.target.closest('.del')) { askDelete(r, i); return; }
      if (e.target.closest('.edit')) { rename(row, r, i); return; }
      if (e.target.closest('.eye')) { r.hidden = !r.hidden; touch(r); save(); refresh(); return; }
      // Sélectionner une corde masquée la ramène : c'est celle sur laquelle on
      // veut travailler, l'œil reste la commande explicite pour la recacher.
      if (r.hidden) { r.hidden = false; touch(r); }
      selectRope(r.id);
      flyToRope(r);
      save(); refresh();
    });
    row.addEventListener('dblclick', () => rename(row, r, i));
    list.appendChild(row);
  });
  $('ropeHint').textContent = state.ropes.length > 1 ? t('ropes.hint') : '';
}

function rename(row, r, i) {
  const nm = row.querySelector('.nm');
  if (!nm) return;
  const input = document.createElement('input');
  input.type = 'text'; input.className = 'rename'; input.maxLength = 40;
  input.placeholder = t('ropes.default', { n: i + 1 }); input.value = r.name || '';
  nm.replaceWith(input);
  input.focus(); input.select();
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    r.name = input.value.trim().slice(0, 40);
    touch(r); save(); refresh();
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') commit();
    else if (e.key === 'Escape') { done = true; renderRopeList(); }
  });
  input.addEventListener('blur', commit);
  input.addEventListener('click', e => e.stopPropagation());
}

function askDelete(r, i) {
  if (!confirm(t('ropes.confirmDelete', { name: ropeName(r, i) }))) return;
  removeRope(r.id); save(); refresh();
}

$('btnAddRope').addEventListener('click', () => {
  const on = !arm.addRope;
  disarm();
  arm.addRope = on;
  syncArmed();
  if (on) collapse(true);
});

/** reflète l'état d'armement sur les boutons et l'indice de la carte */
function syncArmed() {
  $('btnAddRope').classList.toggle('armed', arm.addRope);
  $('btnSetFrom').classList.toggle('armed', arm.point === 'from');
  $('btnAddWp').classList.toggle('armed', arm.point === 'add');
  setHint(arm.addRope ? t('ropes.placeHint')
    : arm.point === 'from' ? t('glide.placeStart')
    : arm.point === 'add' ? (routePoints().length ? t('glide.placeStep') : t('glide.placeArrival'))
    : null);
}
bus.on('disarm', () => { disarm(); syncArmed(); });

/* ---------- réglages de la corde ---------- */

export function renderRope() {
  const r = selRope();
  show($('secRope'), !!r);
  if (!r) return;
  $('ropeRange').value = Math.min(1000, Math.max(20, r.len));
  $('ropeNum').value = r.len;
  $('hRange').max = Math.max(10, r.len);
  $('hRange').value = Math.min(r.len, r.h);
  $('hNum').max = r.len;
  $('hNum').value = Math.round(r.h);
  $('posRange').min = $('posNum').min = -r.sector;
  $('posRange').max = $('posNum').max = r.sector;
  $('posRange').value = $('posNum').value = r.pos;
  $('secRange').value = $('secNum').value = r.sector;
  const pil = ropePilot(r);
  $('kRh').textContent = fmtM(pil.rh);
  $('kArea').textContent = fmtArea(windowArea(r));
  showAnchorAlt(r);
}

/* Altitude du sol sous l'ancrage : charge la tuile de relief si besoin, puis
   affiche aussi l'altitude réelle du pilote — c'est elle qui sert au plané. */
let altToken = 0;
async function showAnchorAlt(r) {
  const tok = ++altToken, out = $('kAnchorAlt');
  const z = dem.zoomFor(1500, r.lat);
  const read = () => dem.elevAt(r.lat, r.lng, z, NaN);
  let el = read();
  if (!Number.isFinite(el)) {
    out.textContent = '…';
    try { await dem.ensureCircle({ lat: r.lat, lng: r.lng }, 400, z); } catch { /* hors-ligne */ }
    if (tok !== altToken) return;
    el = read();
  }
  if (tok !== altToken || selRope()?.id !== r.id) return;
  out.textContent = Number.isFinite(el)
    ? t('rope.anchorAltFmt', { ground: Math.round(el), pilot: Math.round(el + Math.min(r.h, r.len)) })
    : '—';
}

function onRopeInput(apply) {
  return e => {
    const r = selRope();
    if (!r) return;
    const v = Math.round(+e.target.value);
    if (!Number.isFinite(v)) return;
    apply(r, v);
    touch(r);
    renderRope(); renderGrip(); drawRopes(); drawHandles(); scheduleGlide();
  };
}
['ropeRange', 'ropeNum'].forEach(id => $(id).addEventListener('input',
  onRopeInput((r, v) => { r.len = Math.min(5000, Math.max(1, v)); if (r.h > r.len) r.h = r.len; })));
['hRange', 'hNum'].forEach(id => $(id).addEventListener('input',
  onRopeInput((r, v) => { r.h = Math.max(0, Math.min(r.len, v)); })));
['posRange', 'posNum'].forEach(id => $(id).addEventListener('input',
  onRopeInput((r, v) => { r.pos = Math.max(-r.sector, Math.min(r.sector, v)); })));
['secRange', 'secNum'].forEach(id => $(id).addEventListener('input',
  onRopeInput((r, v) => {
    r.sector = Math.max(10, Math.min(90, v));
    r.pos = Math.max(-r.sector, Math.min(r.sector, r.pos));
  })));
['ropeRange', 'ropeNum', 'hRange', 'hNum', 'posRange', 'posNum', 'secRange', 'secNum']
  .forEach(id => $(id).addEventListener('change', () => { save(); renderRopeList(); }));

/* ---------- plané ---------- */

export function renderGlideControls() {
  const g = state.glide;
  $('gOn').checked = g.on;
  show($('gBody'), g.on);
  if (!g.on) return;

  const sel = $('gStart');
  sel.innerHTML = `<option value="">${esc(t('glide.startFree'))}</option>`
    + state.ropes.map((r, i) =>
      `<option value="${r.id}">${esc(t('glide.startFrom', { name: ropeName(r, i) }))}</option>`).join('');
  sel.value = g.ropeId || '';

  const rope = glideRope();
  show($('gAglRow'), !rope);
  show($('btnSetFrom'), !rope);
  $('btnSetFrom').textContent = g.from ? t('glide.move') : t('glide.place');
  $('gAgl').value = g.agl;
  $('gStartRow').classList.toggle('sel', !!rope || !!g.from);

  const ws = $('wingSel'), ss = $('sizeSel');
  ws.innerHTML = Object.entries(WINGS).map(([k, w]) =>
    `<option value="${k}">${esc(w.name)}</option>`).join('');
  ws.value = g.wingKey;
  ss.innerHTML = Object.keys(WINGS[g.wingKey].sizes).map(s =>
    `<option value="${s}">${esc(s)}</option>`).join('');
  ss.value = g.wingSize;
  $('gVx').value = g.vx; $('gFbest').value = g.fBest; $('gFplan').value = g.fPlan;
  $('gMargin').value = g.margin;
  $('gTerrain').checked = g.terrain;
  $('kClearLabel').textContent = t(g.terrain ? 'glide.clearLabelTerrain' : 'glide.clearLabelFlat');
  renderRoute(lastGlide);
}

/** Le départ et les points du trajet, avec leurs altitudes. C'est ici qu'on
    lit « je pars de 1790 m et j'arrive 219 m au-dessus du sol ». */
function renderRoute(g) {
  const rope = glideRope(), st = state.glide;
  const info = $('gStartInfo');
  if (rope) {
    info.innerHTML = esc(t('glide.startOnRope', { name: ropeName(rope), h: Math.round(rope.h) }))
      + (g && g.terrain ? '<br>' + t('glide.startInfo',
          { ground: Math.round(g.groundAtAnchor), agl: Math.round(g.agl), alt: Math.round(g.alt0) }) : '');
  } else if (!st.from) {
    info.textContent = t('glide.startNotPlaced');
  } else {
    info.innerHTML = g && g.terrain
      ? t('glide.startInfo', { ground: Math.round(g.groundAtAnchor), agl: Math.round(g.agl), alt: Math.round(g.alt0) })
      : `${st.from.lat.toFixed(4)}, ${st.from.lng.toFixed(4)}`;
  }

  const pts = routePoints(), box = $('gRoute');
  if (!pts.length) {
    box.innerHTML = `<div class="pt-empty">${esc(t('glide.noArrival'))}</div>`;
    return;
  }
  box.innerHTML = '';
  pts.forEach((p, i) => {
    const last = i === pts.length - 1;
    const leg = g && g.legs ? g.legs[i] : null;
    const row = document.createElement('div');
    row.className = 'ptrow';
    let detail;
    if (leg && g.terrain) {
      const vars = { ground: Math.round(leg.endGround), alt: Math.round(leg.endAlt),
                     clear: Math.round(leg.endClear) };
      detail = `<div class="sub pt-info${leg.endClear < 0 ? ' no' : ''}">`
        + (leg.endClear >= 0 ? t('glide.ptInfo', vars) : t('glide.ptUnreached', vars)) + '</div>';
    } else if (leg) {
      detail = `<div class="sub pt-info${leg.minClear < 0 ? ' no' : ''}">`
        + t('glide.legLeft', { m: Math.round(leg.minClear) }) + '</div>';
    } else {
      detail = `<div class="sub pt-info">${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}</div>`;
    }
    row.innerHTML = `<span class="pt-tag">${last ? 'A' : i + 1}</span><div class="pt-main">`
      + `<div class="pt-name">${esc(last ? t('glide.arrival') : t('glide.step', { n: i + 1 }))}</div>`
      + detail + `</div><button class="ghost pt-act del" title="${esc(t('ropes.delete'))}">✕</button>`;
    row.querySelector('.del').addEventListener('click', () => {
      removeRoutePoint(i); save(); refresh();
    });
    box.appendChild(row);
  });
}

$('gOn').addEventListener('change', e => {
  state.glide.on = e.target.checked;
  if (state.glide.on && !state.glide.ropeId && !state.glide.from && selRope())
    state.glide.ropeId = state.sel;
  disarm(); save(); refresh();
});
$('gStart').addEventListener('change', e => {
  state.glide.ropeId = e.target.value || null;
  if (state.glide.ropeId) selectRope(state.glide.ropeId);
  save(); refresh();
});
$('btnSetFrom').addEventListener('click', () => {
  const on = arm.point !== 'from';
  disarm();
  arm.point = on ? 'from' : null;
  syncArmed();
  if (on) collapse(true);
});
$('btnAddWp').addEventListener('click', () => {
  const on = arm.point !== 'add';
  disarm();
  arm.point = on ? 'add' : null;
  syncArmed();
  if (on) collapse(true);
});
$('gAgl').addEventListener('input', e => {
  const v = +e.target.value;
  if (Number.isFinite(v)) { state.glide.agl = Math.max(0, Math.min(6000, v)); scheduleGlide(); save(); }
});
$('wingSel').addEventListener('change', e => {
  state.glide.wingKey = e.target.value;
  state.glide.wingSize = Object.keys(WINGS[e.target.value].sizes)[0];
  applyWing(); save(); renderGlideControls(); scheduleGlide();
});
$('sizeSel').addEventListener('change', e => {
  state.glide.wingSize = e.target.value;
  applyWing(); save(); renderGlideControls(); scheduleGlide();
});
[['gVx', 'vx'], ['gFbest', 'fBest'], ['gFplan', 'fPlan'], ['gMargin', 'margin']]
  .forEach(([id, key]) => $(id).addEventListener('input', e => {
    const v = +e.target.value;
    if (!Number.isFinite(v)) return;
    state.glide[key] = v;          // saisie libre : la voile choisie n'est pas retouchée
    scheduleGlide(); save();
  }));
$('gTerrain').addEventListener('change', e => {
  state.glide.terrain = e.target.checked;
  renderGlideControls(); scheduleGlide(); save();
});

/* lectures du plané — alimentées par l'événement « glide » de la carte */
let lastGlide = null;
bus.on('glide', g => {
  lastGlide = g && g.legs && g.legs.length ? g : null;
  const vd = $('gVerdict');
  if (!g || g.noStart) {
    show(vd, false);
    ['kReach', 'kReachMax', 'kDist', 'kBrg', 'kComp', 'kDrop', 'kClear', 'kTime']
      .forEach(id => { $(id).textContent = '—'; });
    $('gLegs').innerHTML = '';
    hideProfile(); renderRoute(null); renderGrip();
    return;
  }
  $('kReach').textContent = fmtM(g.reachDown);
  // en montagne la meilleure direction n'est pas celle du vent mais celle où le
  // sol descend : on affiche les deux
  $('kReachMax').textContent = g.reachMax
    ? t('glide.reachMaxFmt', { d: fmtM(g.reachMax), brg: Math.round(g.reachMaxAz),
                               card: cardinal(g.reachMaxAz) }) : '—';
  const legs = g.legs;
  if (!legs.length) {
    show(vd, false);
    ['kDist', 'kBrg', 'kComp', 'kDrop', 'kClear', 'kTime'].forEach(id => { $(id).textContent = '—'; });
    $('gLegs').innerHTML = '';
    hideProfile();
  } else {
    const last = legs[legs.length - 1];
    const minClear = Math.min(...legs.map(l => l.minClear));
    const blockedByGround = g.terrain && legs.some(l => l.v === 'no' && l.minClear < 0);
    show(vd, true);
    vd.className = 'verdict ' + g.worst;
    vd.textContent = g.worst === 'ok' ? t('glide.verdictOk')
      : g.worst === 'warn' ? t('glide.verdictWarn')
      : blockedByGround ? t('glide.verdictTerrain') : t('glide.verdictFar');
    $('kDist').textContent = fmtM(g.cumD);
    $('kBrg').textContent = Math.round(last.brg) + '° ' + cardinal(last.brg);
    $('kComp').textContent = (last.comp >= 0 ? '+' : '') + last.comp.toFixed(1)
      + ' m/s ' + t(last.comp >= 0 ? 'glide.tailwind' : 'glide.headwind');
    $('kDrop').textContent = g.terrain
      ? t('glide.dropTerrain', { dh: Math.round(g.cumDh), alt: Math.round(g.alt0) })
      : t('glide.dropFlat', { dh: Math.round(g.cumDh), agl: Math.round(g.agl) });
    $('kClear').textContent = m(minClear);
    $('kClear').style.color = minClear >= state.glide.margin ? '' : '#e5544d';
    $('kClearLabel').textContent = t(g.terrain ? 'glide.clearLabelTerrain' : 'glide.clearLabelFlat');
    $('kTime').textContent = g.cumT.toFixed(0) + ' s · '
      + (g.cumT > 0 ? (g.cumD / g.cumT * 3.6).toFixed(0) : 0) + ' km/h';
    $('gLegs').innerHTML = legs.map((l, i) => {
      const from = i === 0 ? 'D' : String(i);
      const to = i === legs.length - 1 ? 'A' : String(i + 1);
      return `<div class="kv"><span class="k">${from}→${to} ${fmtM(l.D)} · ${Math.round(l.brg)}°</span>`
        + `<span class="v" style="color:${SEG[l.v]}">`
        + t(g.terrain ? 'glide.legMargin' : 'glide.legLeft', { m: Math.round(l.minClear) })
        + '</span></div>';
    }).join('');
    drawProfile(g);
  }
  if (g.over) { vd.className = 'verdict no'; vd.textContent = t('glide.verdictWind'); show(vd, true); }
  $('gTerrainMsg').textContent = g.demMsg
    || t(state.glide.terrain ? 'glide.terrainOn' : 'glide.terrainOff');
  $('gTerrainMsg').className = g.demMsg ? 'sub msg warn' : 'sub';
  renderRoute(g);
  renderGrip();
});

/* ---------- profil d'altitude ---------- */

function hideProfile() {
  $('profile').classList.remove('on');
  document.body.classList.remove('with-profile');
  $('profNote').textContent = '';
}

function drawProfile(g) {
  const box = $('profile'), cv = $('profCanvas');
  if (!g.terrain || !g.profile.length) { hideProfile(); return; }
  box.classList.add('on');
  document.body.classList.add('with-profile');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * dpr; cv.height = h * dpr;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const pts = [], best = [];
  for (const seg of g.profile) {
    for (const p of seg.leg.prof.pts) pts.push({ d: seg.offset + p.d, ground: p.ground, alt: p.alt });
    for (const p of seg.legBest.prof.pts) best.push({ d: seg.offset + p.d, alt: p.alt });
  }
  if (pts.length < 2) { hideProfile(); return; }

  const maxD = pts[pts.length - 1].d || 1;
  const lo = Math.min(...pts.map(p => Math.min(p.ground, p.alt))) - 20;
  const hi = Math.max(...pts.map(p => Math.max(p.ground, p.alt)), ...best.map(p => p.alt)) + 20;
  const X = d => 34 + (w - 44) * d / maxD;
  const Y = a => h - 16 - (h - 26) * (a - lo) / Math.max(1, hi - lo);

  ctx.font = '10px system-ui, sans-serif';
  ctx.fillStyle = '#7f958d';
  ctx.strokeStyle = '#1e332d';
  ctx.lineWidth = 1;
  for (const a of [lo, (lo + hi) / 2, hi]) {
    ctx.beginPath(); ctx.moveTo(30, Y(a)); ctx.lineTo(w - 6, Y(a)); ctx.stroke();
    ctx.fillText(Math.round(a) + '', 2, Y(a) + 3);
  }
  ctx.fillText(fmtM(maxD), w - 48, h - 3);

  ctx.beginPath();                                      // relief
  ctx.moveTo(X(0), Y(lo));
  for (const p of pts) ctx.lineTo(X(p.d), Y(p.ground));
  ctx.lineTo(X(maxD), Y(lo));
  ctx.closePath();
  ctx.fillStyle = '#8b735566'; ctx.fill();
  ctx.strokeStyle = '#8b7355'; ctx.lineWidth = 1.4; ctx.stroke();

  const line = (arr, color, dash) => {
    ctx.setLineDash(dash); ctx.beginPath();
    arr.forEach((p, i) => i ? ctx.lineTo(X(p.d), Y(p.alt)) : ctx.moveTo(X(p.d), Y(p.alt)));
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
  };
  line(best, '#cdeede', [5, 5]);
  line(pts, '#79d29a', []);

  const worst = pts.reduce((b, p) => (p.alt - p.ground < b.alt - b.ground ? p : b), pts[0]);
  const clear = worst.alt - worst.ground;
  ctx.strokeStyle = clear >= state.glide.margin ? '#79d29a' : '#e5544d';
  ctx.setLineDash([2, 3]); ctx.beginPath();
  ctx.moveTo(X(worst.d), Y(worst.ground)); ctx.lineTo(X(worst.d), Y(worst.alt));
  ctx.stroke(); ctx.setLineDash([]);
  $('profNote').textContent = t('prof.minMargin', { m: Math.round(clear), d: fmtM(worst.d) });
  $('profNote').style.color = clear >= state.glide.margin ? '#79d29a' : '#e5544d';
}

/* ---------- partage ---------- */

function flash(el, text, cls = 'msg ok', ms = 5000) {
  el.textContent = text; el.className = cls;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.textContent = ''; el.className = 'msg'; }, ms);
}
async function copyLink(ropes) {
  const url = location.origin + location.pathname + encodeShare(ropes);
  try { await navigator.clipboard.writeText(url); flash($('shareMsg'), t('share.copied')); }
  catch { window.prompt(t('share.prompt'), url); }
}
$('btnShare').addEventListener('click', () => copyLink(state.ropes));
$('btnShareOne').addEventListener('click', () => {
  const r = selRope();
  if (!r) return flash($('shareMsg'), t('share.noRope'), 'msg err');
  copyLink([r]);
});

/* ---------- synchro ---------- */

let syncWasOn = null;
export function renderSync() {
  const on = sync.validKey(state.sync.key);
  show($('syncOff'), !on);
  show($('syncOn'), on);
  // sans synchro, « j'ai un code » est l'action probable : on l'ouvre d'office
  if (on !== syncWasOn) { $('joinDetails').open = !on; syncWasOn = on; }
  if (!on) { endPairCode(false); show($('pairBox'), false); }
  $('syncSummary').textContent = on
    ? (state.sync.lastAt
        ? t('sync.activeAt', { t: new Date(state.sync.lastAt).toLocaleString(
            lang === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) })
        : t('sync.active'))
    : t('sync.title');
  if (on) {
    $('syncKeyText').textContent = state.sync.key;
    if ($('qrBox').dataset.key !== state.sync.key) {
      $('qrBox').innerHTML = toSvg(sync.pairingUrl(), { scale: 7, quiet: 3 });
      $('qrBox').dataset.key = state.sync.key;
    }
  }
}
$('btnSyncOn').addEventListener('click', async () => {
  state.sync = { key: sync.generateKey(), rev: 0, lastAt: 0 };
  save(); renderSync(); $('syncDetails').open = true;
  await runSync();
});
$('btnSyncNow').addEventListener('click', runSync);

/* ---------- relier un appareil ---------- */

const hhmm = d => d.toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
let pairTimer = null, pairPoll = null;
function endPairCode(expired) {
  clearTimeout(pairTimer); clearInterval(pairPoll);
  pairTimer = pairPoll = null;
  if (expired) { show($('pairBox'), false); flash($('pairMsg'), t('sync.codeExpired'), 'msg', 8000); }
}
$('btnPairCode').addEventListener('click', async () => {
  const btn = $('btnPairCode');
  btn.disabled = true;
  try {
    const { code, ttl } = await sync.offerCode();
    $('pairCode').textContent = code.slice(0, 3) + ' ' + code.slice(3);
    $('pairExp').textContent = t('sync.codeExp', { t: hhmm(new Date(Date.now() + ttl * 1000)) });
    show($('pairBox'), true);
    endPairCode(false);
    pairTimer = setTimeout(() => endPairCode(true), ttl * 1000);
    // tant que le code est affiché, on guette l'arrivée des cordes de l'autre
    // appareil : sinon elles n'apparaîtraient ici qu'à la prochaine synchro
    pairPoll = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      sync.syncNow().then(r => { if (r.changed) refresh(); }).catch(() => {});
    }, 8000);
  } catch (e) {
    flash($('pairMsg'), t('sync.failed', { err: e.message }), 'msg err', 8000);
  } finally { btn.disabled = false; }
});

/** Relie cet appareil au carnet de clé `key` : le carnet local y est fusionné. */
export async function joinKey(key) {
  endPairCode(false); show($('pairBox'), false);
  if (key !== state.sync.key) state.sync = { key, rev: 0, lastAt: 0 };
  save(); renderSync();
  $('syncDetails').open = true;
  const msg = $('joinMsg');
  msg.className = 'msg'; msg.textContent = t('sync.joining');
  try {
    const r = await sync.syncNow();
    $('joinDetails').open = false;
    flash($('syncMsg'), t('sync.joined', { n: r.ropes }));
    msg.textContent = '';
    renderSync(); refresh(); fitAll();
  } catch (e) {
    flash(msg, t('sync.failed', { err: e.message }), 'msg err', 8000);
  }
}
async function joinFromInput() {
  const input = $('joinInput'), msg = $('joinMsg');
  const p = sync.parsePairInput(input.value);
  if (!p) { flash(msg, t('sync.joinBad'), 'msg err', 6000); return; }
  $('btnJoin').disabled = true;
  try {
    const key = p.key || await sync.claimCode(p.code);
    input.value = '';
    await joinKey(key);
  } catch (e) {
    flash(msg, t('sync.joinFailed', { err: e.message }), 'msg err', 8000);
  } finally { $('btnJoin').disabled = false; }
}
$('btnJoin').addEventListener('click', joinFromInput);
$('joinInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinFromInput(); });
$('btnSyncOff').addEventListener('click', () => {
  if (!confirm(t('sync.confirmForget'))) return;
  sync.forgetKey(); renderSync();
});
export async function runSync() {
  const msg = $('syncMsg');
  msg.className = 'msg'; msg.textContent = t('sync.running');
  try {
    const r = await sync.syncNow();
    flash(msg, t(r.changed ? 'sync.updated' : 'sync.upToDate', { n: r.ropes }));
    renderSync(); refresh();
  } catch (e) {
    flash(msg, t('sync.failed', { err: e.message }), 'msg err', 8000);
  }
}

/* ---------- export / import ---------- */

$('btnExport').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(snapshot(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `airsurfx-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  flash($('ioMsg'), t('io.exported', { n: state.ropes.length }));
});
$('btnImport').addEventListener('click', () => $('fileImport').click());
$('fileImport').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.ropes)) throw new Error('format');
    const before = state.ropes.length;
    applyMerged(mergeDocs({ ropes: state.ropes, deleted: state.deleted },
                          { ropes: d.ropes.map(normRope).filter(Boolean), deleted: d.deleted || [] }));
    save(); refresh();
    flash($('ioMsg'), t('io.merged', { before, after: state.ropes.length }));
  } catch (err) {
    flash($('ioMsg'), t('io.failed', { err: err.message }), 'msg err');
  }
  e.target.value = '';
});

/* ---------- indices, occupation ---------- */

export function setHint(html) {
  const el = $('hint');
  if (!html) { el.classList.add('hide'); return; }
  el.innerHTML = html;
  el.classList.remove('hide');
}
bus.on('busy', txt => {
  const el = $('busy');
  el.textContent = txt || '';
  el.classList.toggle('on', !!txt);
});

/* ---------- feuille du panneau ---------- */

const panel = $('panel'), grip = $('grip');
export function collapse(down) {
  panel.classList.toggle('down', down);
  grip.setAttribute('aria-expanded', String(!down));
  grip.setAttribute('aria-label', t(down ? 'panel.open' : 'panel.close'));
}
/* Clic = bascule. Glissement vertical = ouvre vers le haut, referme vers le bas :
   c'est le geste attendu d'une feuille qui dépasse en bas d'écran. */
let gripY = null, gripMoved = false;
grip.addEventListener('pointerdown', e => {
  gripY = e.clientY; gripMoved = false;
  grip.setPointerCapture(e.pointerId);
});
grip.addEventListener('pointermove', e => {
  if (gripY === null) return;
  const dy = e.clientY - gripY;
  if (Math.abs(dy) < 26) return;
  gripMoved = true;
  collapse(dy > 0);
  gripY = null;
});
grip.addEventListener('pointerup', () => {
  if (gripY !== null && !gripMoved) collapse(!panel.classList.contains('down'));
  gripY = null;
});
grip.addEventListener('pointercancel', () => { gripY = null; });

export function renderGrip() {
  const r = selRope(), g = state.glide;
  const bits = [];
  if (r) bits.push(`<b>${esc(ropeName(r))}</b> ${fmtM(r.len)} · ${r.wind.dir}° ${r.wind.kt} kt`);
  else bits.push('<b>AirsurfX</b>');
  if (g.on) {
    const v = lastGlide ? { ok: '✓', warn: '⚠', no: '✕' }[lastGlide.worst] : null;
    bits.push(t('glide.title').toLowerCase() + ' ' + (v || '·'));
  }
  $('gripRead').innerHTML = bits.join(' — ');
}

/* ---------- langue ---------- */

function renderLang() {
  $('langSel').querySelectorAll('button').forEach(b => {
    b.classList.toggle('on', b.dataset.lang === lang);
    b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  });
}
$('langSel').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  setLang(b.dataset.lang, () => {
    renderLang();
    refresh();
    if (lastGlide) drawProfile(lastGlide);
  });
});

/* ---------- recherche & géolocalisation ---------- */

const searchBox = $('searchBox'), searchRes = $('searchRes');
let searchTimer = null;
searchBox.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = searchBox.value.trim();
  if (q.length < 3) { showBlock(searchRes, false); return; }
  searchTimer = setTimeout(async () => {
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q='
        + encodeURIComponent(q), { headers: { 'Accept-Language': lang } });
      const items = await r.json();
      searchRes.innerHTML = '';
      items.forEach(it => {
        const d = document.createElement('div');
        d.textContent = it.display_name;
        d.addEventListener('click', () => {
          showBlock(searchRes, false);
          searchBox.value = it.display_name.split(',')[0];
          map.setView([+it.lat, +it.lon], 15);
          searchBox.blur();
        });
        searchRes.appendChild(d);
      });
      showBlock(searchRes, items.length > 0);
    } catch { showBlock(searchRes, false); }
  }, 350);
});
document.addEventListener('click', e => {
  if (!searchRes.contains(e.target) && e.target !== searchBox) showBlock(searchRes, false);
});
/* Position GPS : un bouton qui s'allume et s'éteint. Le message passe par la
   bulle d'aide de la carte — sur mobile le panneau est souvent replié et un
   message qui y serait affiché ne se verrait pas. */
const btnGeo = $('btnGeo');
let geoToast = null;
function geoHint(key) {
  const txt = t(key);
  setHint(txt); geoToast = txt;
  setTimeout(() => { if (geoToast === txt && $('hint').textContent === txt) { setHint(null); geoToast = null; } }, 5000);
}
function renderGeo() {
  const on = locate.isOn();
  btnGeo.classList.toggle('on', on);
  btnGeo.classList.toggle('wait', on && !locate.hasFix());
  btnGeo.setAttribute('aria-pressed', on ? 'true' : 'false');
  const label = t(on ? 'geo.titleOn' : 'geo.title');
  btnGeo.title = label; btnGeo.setAttribute('aria-label', label);
}
const geoState = () => renderGeo();
btnGeo.addEventListener('click', () => {
  if (locate.isOn()) { locate.stop(geoState); return; }
  locate.start(geoState, code => {
    renderGeo();
    geoHint(code === 'denied' ? 'geo.denied' : 'geo.unavailable');
  }, () => renderGeo());
});

/* ---------- rafraîchissement global ---------- */

export function refresh() {
  applyStatic();
  renderLang(); renderGeo();
  renderRopeList(); renderRope(); renderWind(); renderGlideControls(); renderSync(); renderGrip();
  syncArmed();
  drawRopes(); drawHandles(); scheduleGlide(0);
  if (!arm.addRope && !arm.point)
    setHint(state.ropes.length || state.glide.on ? null : t('ropes.firstHint'));
}
bus.on('refresh', refresh);
bus.on('refresh-light', () => {
  renderRopeList(); renderRope(); renderWind(); renderGrip(); renderRoute(lastGlide);
});
// le vent et la longueur se règlent AUSSI depuis la carte : les lectures suivent
bus.on('rope-live', () => { renderRope(); renderWind(); renderGrip(); });
window.addEventListener('resize', () => { if (lastGlide) drawProfile(lastGlide); });
