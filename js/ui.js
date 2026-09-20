/* ui.js — panneau, lectures et contrôles. Une seule page : plus d'onglets de
   mode, la corde sélectionnée et le plané cohabitent dans la même colonne. */
'use strict';

import { norm360, cardinal, fmtM, fmtArea, esc, D2R, R2D } from './geo.js';
import { ropePilot, windowArea } from './geomrope.js';
import { WINGS } from './wings.js';
import { state, selRope, glideRope, ropeName, windContext, setActiveWind, applyWing,
         selectRope, removeRope, touch, save, encodeShare, snapshot,
         mergeDocs, applyMerged, normRope } from './store.js';
import { forecast, nearestSlot, slotLabel } from './wind.js';
import * as sync from './sync.js';
import { toSvg } from './qr.js';
import { map, drawRopes, drawHandles, scheduleGlide, flyToRope, arm, SEG } from './map.js';
import * as dem from './dem.js';
import { bus } from './bus.js';

const $ = id => document.getElementById(id);
// `display = ''` retire le style en ligne et laisse la feuille de style décider :
// c'est ce qu'on veut pour les éléments masqués par un style en ligne. Pour ceux
// que le CSS masque par défaut (#searchRes), il faut imposer une valeur.
const show = (el, on) => { el.style.display = on ? '' : 'none'; };
const showBlock = (el, on) => { el.style.display = on ? 'block' : 'none'; };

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
  compass.innerHTML =
    `<circle cx="${c}" cy="${c}" r="${r}" fill="#0e1a16" stroke="#1e332d" stroke-width="2"/>${ticks}`
    + `<text x="${c}" y="${c - r + 19}" text-anchor="middle" class="card-n">N</text>`
    + `<text x="${c + r - 16}" y="${c + 4}" text-anchor="middle">E</text>`
    + `<text x="${c}" y="${c + r - 11}" text-anchor="middle">S</text>`
    + `<text x="${c - r + 16}" y="${c + 4}" text-anchor="middle">O</text>`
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
  const { wind, label } = windContext();
  $('windScope').textContent = label;
  $('windBig').textContent = `${wind.dir}° · ${cardinal(wind.dir)} · ${wind.kt} kt`;
  $('windDir').value = wind.dir;
  $('windKt').value = wind.kt;
  $('fcMsg').textContent = wind.src === 'forecast' && wind.at
    ? 'prévision du ' + new Date(wind.at).toLocaleString('fr-FR',
        { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
  $('fcMsg').className = 'msg';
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
  const at = rope || glideRope() || (state.glide.from ? { lat: state.glide.from.lat, lng: state.glide.from.lng } : null)
    || (state.ropes[0] || null) || { lat: map.getCenter().lat, lng: map.getCenter().lng };
  const msg = $('fcMsg');
  msg.className = 'msg'; msg.textContent = 'Récupération de la prévision…';
  try {
    fcData = await forecast(at.lat, at.lng);
    const sel = $('fcSel');
    sel.innerHTML = fcData.slots.map((s, i) =>
      `<option value="${i}">${slotLabel(s, fcData.tz)} — ${s.kt} kt ${s.dir}° ${cardinal(s.dir)}`
      + (s.gust >= s.kt + 5 ? ` (raf. ${s.gust})` : '') + '</option>').join('');
    const i = nearestSlot(fcData.slots);
    sel.value = i;
    show(sel, true);
    applySlot(i);
    msg.className = 'msg ok';
    msg.textContent = `Prévision ${fcData.tz}${fcData.elevation != null ? ' · sol ' + Math.round(fcData.elevation) + ' m' : ''}`;
  } catch (e) {
    msg.className = 'msg err';
    msg.textContent = 'Prévision indisponible : ' + e.message;
  }
});
function applySlot(i) {
  const s = fcData?.slots[i];
  if (!s) return;
  setActiveWind(s.dir, s.kt, 'forecast', s.t);
  renderWind(); renderRopeList(); drawRopes(); drawHandles(); scheduleGlide(); save();
  $('fcMsg').className = 'msg ok';
  $('fcMsg').textContent = `${slotLabel(s, fcData.tz)} · ${s.kt} kt, rafales ${s.gust} kt`;
}
$('fcSel').addEventListener('change', e => applySlot(+e.target.value));

/* ---------- liste des cordes ---------- */

const windChip = w => `<span class="wchip"><svg width="11" height="11" viewBox="0 0 11 11">`
  + `<g transform="rotate(${(w.dir + 180) % 360} 5.5 5.5)"><path d="M5.5 1 L5.5 10 M5.5 10 L3 7 M5.5 10 L8 7" `
  + `stroke="#f2a23d" stroke-width="1.6" fill="none" stroke-linecap="round"/></g></svg>`
  + `${w.dir}° ${w.kt} kt</span>`;

export function renderRopeList() {
  const list = $('ropeList');
  list.innerHTML = '';
  if (!state.ropes.length) {
    list.innerHTML = '<div class="rope-empty">Aucune corde. Touche « + ajouter » puis la carte.</div>';
    $('ropeHint').textContent = '';
    return;
  }
  state.ropes.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'rope-row' + (r.id === state.sel ? ' sel' : '');
    row.innerHTML = `<span class="dot"></span><div class="main">`
      + `<div class="nm">${esc(ropeName(r, i))}</div>`
      + `<div class="meta">${fmtM(r.len)}${r.h ? ' · h ' + Math.round(r.h) : ''} ${windChip(r.wind)}</div>`
      + `</div><button class="ghost edit" title="Renommer">✎</button>`
      + `<button class="ghost del" title="Supprimer">✕</button>`;
    row.addEventListener('click', e => {
      if (e.target.closest('.del')) { askDelete(r, i); return; }
      if (e.target.closest('.edit')) { rename(row, r, i); return; }
      selectRope(r.id);
      flyToRope(r);                      // cliquer une corde y positionne la carte
      save(); refresh();
    });
    row.addEventListener('dblclick', () => rename(row, r, i));
    list.appendChild(row);
  });
  $('ropeHint').textContent = state.ropes.length > 1
    ? 'Toucher une corde y recentre la carte et bascule tout sur son vent.' : '';
}

function rename(row, r, i) {
  const nm = row.querySelector('.nm');
  if (!nm) return;
  const input = document.createElement('input');
  input.type = 'text'; input.className = 'rename'; input.maxLength = 40;
  input.placeholder = 'Corde ' + (i + 1); input.value = r.name || '';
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
  if (!confirm(`Supprimer « ${ropeName(r, i)} » ?`)) return;
  removeRope(r.id); save(); refresh();
}

$('btnAddRope').addEventListener('click', () => {
  arm.addRope = !arm.addRope;
  arm.target = false;
  $('btnAddRope').classList.toggle('armed', arm.addRope);
  setHint(arm.addRope ? 'Touche la carte pour poser l\'ancrage' : null);
  if (arm.addRope) collapse(true);
});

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
  const t = ++altToken, out = $('kAnchorAlt');
  const z = dem.zoomFor(1500, r.lat);
  const read = () => dem.elevAt(r.lat, r.lng, z, NaN);
  let el = read();
  if (!Number.isFinite(el)) {
    out.textContent = '…';
    try { await dem.ensureCircle({ lat: r.lat, lng: r.lng }, 400, z); } catch { /* hors-ligne */ }
    if (t !== altToken) return;
    el = read();
  }
  if (t !== altToken || selRope()?.id !== r.id) return;
  out.textContent = Number.isFinite(el)
    ? `${Math.round(el)} m · pilote ${Math.round(el + Math.min(r.h, r.len))} m`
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
  sel.innerHTML = '<option value="">Point libre sur la carte</option>'
    + state.ropes.map((r, i) => `<option value="${r.id}">Depuis ${esc(ropeName(r, i))}</option>`).join('');
  sel.value = g.ropeId || '';

  const rope = glideRope();
  show($('gAglRow'), !rope);
  $('gAgl').value = g.agl;
  $('gStartInfo').innerHTML = rope
    ? `Départ = position du pilote sur <b>${esc(ropeName(rope))}</b>, à ${Math.round(rope.h)} m.`
      + ' Règle la hauteur dans « Réglages de la corde ».'
    : (g.from ? '' : 'Touche « Placer une arrivée » puis la carte pour poser le départ.');

  const ws = $('wingSel'), ss = $('sizeSel');
  ws.innerHTML = Object.entries(WINGS).map(([k, w]) =>
    `<option value="${k}">${esc(w.name)}</option>`).join('');
  ws.value = g.wingKey;
  ss.innerHTML = Object.keys(WINGS[g.wingKey].sizes).map(s =>
    `<option value="${s}">${s}</option>`).join('');
  ss.value = g.wingSize;
  $('gVx').value = g.vx; $('gFbest').value = g.fBest; $('gFplan').value = g.fPlan;
  $('gMargin').value = g.margin;
  $('gTerrain').checked = g.terrain;
  $('gTerrainMsg').textContent = g.terrain
    ? 'La zone atteignable s\'arrête là où le sol rattrape la trajectoire.'
    : 'Sol plat supposé : la zone est le cercle décalé théorique.';
}

$('gOn').addEventListener('change', e => {
  state.glide.on = e.target.checked;
  if (state.glide.on && !state.glide.ropeId && !state.glide.from && selRope())
    state.glide.ropeId = state.sel;
  save(); refresh();
});
$('gStart').addEventListener('change', e => {
  state.glide.ropeId = e.target.value || null;
  if (state.glide.ropeId) selectRope(state.glide.ropeId);
  save(); refresh();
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
    // saisie libre : on ne retouche pas la voile sélectionnée, seulement le réglage
    state.glide[key] = v;
    scheduleGlide(); save();
  }));
$('gTerrain').addEventListener('change', e => {
  state.glide.terrain = e.target.checked;
  renderGlideControls(); scheduleGlide(); save();
});
$('btnTarget').addEventListener('click', () => {
  arm.target = !arm.target; arm.addRope = false;
  $('btnAddRope').classList.remove('armed');
  $('btnTarget').classList.toggle('armed', arm.target);
  const needStart = !state.glide.ropeId && !state.glide.from;
  setHint(arm.target ? (needStart ? 'Touche la carte : d\'abord le <b>départ</b>' : 'Touche la carte pour l\'<b>arrivée</b>') : null);
  if (arm.target) collapse(true);
});
$('btnGReset').addEventListener('click', () => {
  state.glide.to = null; state.glide.wp = [];
  if (!state.glide.ropeId) state.glide.from = null;
  arm.target = false; $('btnTarget').classList.remove('armed');
  save(); refresh();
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
    hideProfile();
    renderGrip();
    return;
  }
  $('kReach').textContent = fmtM(g.reachDown);
  // en montagne la meilleure direction n'est pas celle du vent mais celle où le
  // sol descend : on affiche les deux
  $('kReachMax').textContent = g.reachMax
    ? `${fmtM(g.reachMax)} vers ${Math.round(g.reachMaxAz)}° ${cardinal(g.reachMaxAz)}` : '—';
  const legs = g.legs;
  if (!legs.length) {
    show(vd, false);
    ['kDist', 'kBrg', 'kComp', 'kDrop', 'kClear', 'kTime'].forEach(id => { $(id).textContent = '—'; });
    $('gLegs').innerHTML = '';
    hideProfile();
  } else {
    const last = legs[legs.length - 1];
    const minClear = Math.min(...legs.map(l => l.minClear));
    show(vd, true);
    vd.className = 'verdict ' + g.worst;
    const blockedByGround = g.terrain && legs.some(l => l.v === 'no' && l.minClear < 0);
    vd.textContent = g.worst === 'ok' ? '✓ Atteignable avec la marge demandée'
      : g.worst === 'warn' ? '⚠ Seulement au best glide — pas de marge'
      : blockedByGround ? '✕ Le relief coupe la trajectoire' : '✕ Hors de portée';
    $('kDist').textContent = fmtM(g.cumD);
    $('kBrg').textContent = Math.round(last.brg) + '° ' + cardinal(last.brg);
    $('kComp').textContent = (last.comp >= 0 ? '+' : '') + last.comp.toFixed(1)
      + ' m/s ' + (last.comp >= 0 ? '(arrière)' : '(face)');
    $('kDrop').textContent = g.terrain
      ? `${Math.round(g.cumDh)} m (départ ${Math.round(g.alt0)} m)`
      : `${Math.round(g.cumDh)} m sur ${Math.round(g.agl)} m disponibles`;
    $('kClear').textContent = Math.round(minClear) + ' m';
    $('kClear').style.color = minClear >= state.glide.margin ? '' : '#e5544d';
    $('kClearLabel').textContent = g.terrain ? 'Marge mini sur le relief' : 'Altitude restante';
    $('kTime').textContent = g.cumT.toFixed(0) + ' s · ' + (g.cumT > 0 ? (g.cumD / g.cumT * 3.6).toFixed(0) : 0) + ' km/h';
    $('gLegs').innerHTML = legs.map((l, i) => {
      const from = i === 0 ? 'D' : (i === 1 ? 'A' : String(i + 1));
      const to = i === 0 ? 'A' : String(i + 2);
      return `<div class="kv"><span class="k">${from}→${to} ${fmtM(l.D)} · ${Math.round(l.brg)}°</span>`
        + `<span class="v" style="color:${SEG[l.v]}">${g.terrain ? 'marge' : 'reste'} ${Math.round(l.minClear)} m</span></div>`;
    }).join('');
    drawProfile(g);
  }
  if (g.over) { vd.className = 'verdict no'; vd.textContent = '✕ Vent ≥ vitesse air : pas de pénétration'; show(vd, true); }
  $('gTerrainMsg').textContent = g.demMsg || (state.glide.terrain
    ? 'La zone atteignable s\'arrête là où le sol rattrape la trajectoire.'
    : 'Sol plat supposé : la zone est le cercle décalé théorique.');
  $('gTerrainMsg').className = g.demMsg ? 'sub msg warn' : 'sub';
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

  const line = (arr, color, dash) => {                  // trajectoires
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
  $('profNote').textContent = `marge mini ${Math.round(clear)} m à ${fmtM(worst.d)}`;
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
  try { await navigator.clipboard.writeText(url); flash($('shareMsg'), 'Lien copié ✓'); }
  catch { window.prompt('Copier le lien :', url); }
}
$('btnShare').addEventListener('click', () => copyLink(state.ropes));
$('btnShareOne').addEventListener('click', () => {
  const r = selRope();
  if (!r) return flash($('shareMsg'), 'Aucune corde sélectionnée', 'msg err');
  copyLink([r]);
});

/* ---------- synchro ---------- */

export function renderSync() {
  const on = sync.validKey(state.sync.key);
  show($('syncOff'), !on);
  show($('syncOn'), on);
  $('syncSummary').textContent = on
    ? 'Synchro active' + (state.sync.lastAt ? ' — ' + new Date(state.sync.lastAt).toLocaleString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '')
    : 'Synchro entre mes appareils';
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
$('btnSyncOff').addEventListener('click', () => {
  if (!confirm('Oublier la clé sur cet appareil ? Le carnet local est conservé.')) return;
  sync.forgetKey(); renderSync();
});
export async function runSync() {
  const msg = $('syncMsg');
  msg.className = 'msg'; msg.textContent = 'Synchronisation…';
  try {
    const r = await sync.syncNow();
    flash(msg, `À jour — ${r.ropes} corde(s)` + (r.changed ? ', carnet mis à jour' : ''));
    renderSync(); refresh();
  } catch (e) {
    flash(msg, 'Échec : ' + e.message, 'msg err', 8000);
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
  flash($('ioMsg'), `${state.ropes.length} corde(s) exportée(s)`);
});
$('btnImport').addEventListener('click', () => $('fileImport').click());
$('fileImport').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.ropes)) throw new Error('fichier non reconnu');
    const before = state.ropes.length;
    applyMerged(mergeDocs({ ropes: state.ropes, deleted: state.deleted },
                          { ropes: d.ropes.map(normRope).filter(Boolean), deleted: d.deleted || [] }));
    save(); refresh();
    flash($('ioMsg'), `Fusionné : ${before} → ${state.ropes.length} corde(s)`);
  } catch (err) {
    flash($('ioMsg'), 'Import impossible : ' + err.message, 'msg err');
  }
  e.target.value = '';
});

/* ---------- indices, occupation, feuille ---------- */

/** remet les boutons « armés » au repos — appelé dès qu'un clic carte a servi */
bus.on('disarm', () => {
  arm.addRope = false; arm.target = false;
  $('btnAddRope').classList.remove('armed');
  $('btnTarget').classList.remove('armed');
  setHint(null);
});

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

const panel = $('panel');
export function collapse(down) { panel.classList.toggle('down', down); }
$('grip').addEventListener('click', () => collapse(!panel.classList.contains('down')));

export function renderGrip() {
  const r = selRope(), g = state.glide;
  const bits = [];
  if (r) bits.push(`<b>${esc(ropeName(r))}</b> ${fmtM(r.len)} · ${r.wind.dir}° ${r.wind.kt} kt`);
  else bits.push('<b>AirsurfX</b>');
  if (g.on) {
    const v = lastGlide ? { ok: '✓', warn: '⚠', no: '✕' }[lastGlide.worst] : null;
    bits.push('plané ' + (v || '·'));
  }
  $('gripRead').innerHTML = bits.join(' — ');
}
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
        + encodeURIComponent(q), { headers: { 'Accept-Language': 'fr' } });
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
$('btnGeo').addEventListener('click', () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    p => map.setView([p.coords.latitude, p.coords.longitude], 16),
    () => flash($('shareMsg'), 'Position indisponible', 'msg err'),
    { enableHighAccuracy: true, timeout: 8000 });
});

/* ---------- rafraîchissement global ---------- */

export function refresh() {
  renderRopeList(); renderRope(); renderWind(); renderGlideControls(); renderSync(); renderGrip();
  drawRopes(); drawHandles(); scheduleGlide(0);
  setHint(state.ropes.length || state.glide.on ? null : 'Touche la carte pour poser ta première corde');
}
bus.on('refresh', refresh);
bus.on('refresh-light', () => { renderRopeList(); renderRope(); renderWind(); renderGrip(); });
// le vent se règle AUSSI depuis la carte (poignée orange) : le cadran doit suivre
bus.on('rope-live', () => { renderRope(); renderWind(); renderGrip(); });
window.addEventListener('resize', () => { if (lastGlide) drawProfile(lastGlide); });
