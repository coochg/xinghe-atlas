#!/usr/bin/env node
// Sync spacecraft & planet positions from JPL Horizons and write public/data/spacecraft.json.
//
//   node scripts/sync.mjs            -> fetch fresh positions (needs internet)
//   node scripts/sync.mjs --offline  -> only re-merge data/missions.json edits, keep cached positions
//   node scripts/sync.mjs --date 2026-12-13  -> positions for a specific UTC date
//
// Hand-edited facts live in data/missions.json. This script never edits that file.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MISSIONS = path.join(ROOT, 'data/missions.json');
const OUT = path.join(ROOT, 'public/data/spacecraft.json');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const AU_KM = 149597870.7;
const C_KMS = 299792.458;

const args = process.argv.slice(2);
const OFFLINE = args.includes('--offline');
const dateArg = args.includes('--date') ? args[args.indexOf('--date') + 1] : null;
const asOf = dateArg ?? new Date().toISOString().slice(0, 10);

// Major bodies drawn in the 3D view (Horizons IDs).
const BODIES = [
  { key: 'mercury', id: '199' }, { key: 'venus', id: '299' }, { key: 'earth', id: '399' },
  { key: 'moon', id: '301' }, { key: 'mars', id: '499' }, { key: 'jupiter', id: '599' },
  { key: 'saturn', id: '699' }, { key: 'uranus', id: '799' }, { key: 'neptune', id: '899' },
  { key: 'pluto', id: '999' },
];
// Small bodies that are mission targets (shown as small markers).
const SMALL = [
  { key: 'kamooalewa', id: '469219;', name_zh: '卡莫奥阿莱瓦 (2016 HO3)' },
  { key: 'didymos', id: '20065803', name_zh: '迪蒂莫斯双小行星' },
  { key: 'apophis', id: '99942;', name_zh: '阿波菲斯 (99942)' },
  { key: 'arrokoth', id: '486958;', name_zh: '阿罗科斯 (486958)' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function horizons(command, center, start, stop, step) {
  const p = new URLSearchParams({
    format: 'json', COMMAND: `'${command}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES',
    EPHEM_TYPE: 'VECTORS', CENTER: `'${center}'`, START_TIME: `'${start}'`, STOP_TIME: `'${stop}'`,
    STEP_SIZE: `'${step}'`, REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'J2000', VEC_TABLE: '1',
    OUT_UNITS: 'KM-S', CSV_FORMAT: 'YES',
  });
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${API}?${p}`);
      if (res.status === 503) throw new Error('Horizons busy (503)');
      const j = await res.json();
      const r = j.result ?? '';
      const a = r.indexOf('$$SOE'), b = r.indexOf('$$EOE');
      if (a < 0) throw new Error((j.error || r.split('\n').find((l) => /No ephemeris|No such|error/i.test(l)) || 'no ephemeris').trim());
      return r.slice(a + 5, b).trim().split('\n').map((line) => {
        const c = line.split(',').map((s) => s.trim());
        return { jd: +c[0], date: c[1], xyz: [+c[2], +c[3], +c[4]] };
      });
    } catch (e) {
      if (attempt === 3 || /no ephemeris|No such/i.test(e.message)) throw e;
      await sleep(1500 * attempt);
    }
  }
}

const sub = (a, b) => a.map((v, i) => v - b[i]);
const norm = (a) => Math.hypot(...a);
const toAU = (v) => v.map((x) => +(x / AU_KM).toFixed(7));
const round = (v, d = 1) => v.map((x) => +x.toFixed(d));

async function main() {
  const manual = JSON.parse(await fs.readFile(MISSIONS, 'utf8'));
  let prev = null;
  try { prev = JSON.parse(await fs.readFile(OUT, 'utf8')); } catch { /* first run */ }
  if (OFFLINE && !prev) throw new Error('--offline needs an existing public/data/spacecraft.json');

  const out = {
    asOf: OFFLINE ? prev.asOf : asOf,
    generatedAt: new Date().toISOString(),
    positionsFetchedAt: OFFLINE ? prev.positionsFetchedAt : new Date().toISOString(),
    rosterReviewedAt: manual.rosterReviewedAt,
    frame: 'Heliocentric ecliptic J2000; helio in AU, geo/moon-relative in km',
    source: 'JPL Horizons API (https://ssd.jpl.nasa.gov/horizons/) + hand-edited data/missions.json',
    bodies: {}, small: {}, moonOrbit: [], missions: [],
  };

  const log = (...a) => console.log(...a);
  if (OFFLINE) {
    Object.assign(out, { bodies: prev.bodies, small: prev.small, moonOrbit: prev.moonOrbit });
  } else {
    log(`Syncing positions for ${asOf} from JPL Horizons…`);
    const t0 = asOf, t1 = addDays(asOf, 1);
    for (const b of BODIES) {
      const v = await horizons(b.id, '500@10', t0, t1, '1d');
      out.bodies[b.key] = { id: b.id, helio: toAU(v[0].xyz) };
      log(`  body ${b.key.padEnd(8)} ok`);
    }
    const moonGeo = await horizons('301', '500@399', addDays(asOf, -14), addDays(asOf, 14), '12h');
    out.moonOrbit = moonGeo.map((p) => round(p.xyz, 0));
    out.bodies.moon.geo = round(moonGeo.find((p) => p.date.includes(fmtCal(asOf)))?.xyz ?? moonGeo[28].xyz, 0);
    for (const s of SMALL) {
      try {
        const v = await horizons(s.id, '500@10', t0, t1, '1d');
        const tr = await horizons(s.id, '500@10', addDays(asOf, -400), asOf, '10d');
        out.small[s.key] = { id: s.id.replace(';', ''), name_zh: s.name_zh, helio: toAU(v[0].xyz), trail: tr.map((p) => toAU(p.xyz)) };
        log(`  small ${s.key.padEnd(10)} ok`);
      } catch (e) { log(`  small ${s.key} FAILED: ${e.message}`); }
    }
  }

  const earthHelioKm = out.bodies.earth.helio.map((x) => x * AU_KM);
  const moonHelioKm = out.bodies.moon.helio.map((x) => x * AU_KM);

  for (const m of manual.missions) {
    const old = prev?.missions?.find((x) => x.id === m.id)?.position;
    let pos = null;
    if (OFFLINE) {
      pos = old ?? null;
    } else if (m.horizons_id) {
      try {
        pos = await horizonsPosition(m, earthHelioKm, moonHelioKm);
        log(`  ${m.id.padEnd(22)} horizons ${m.horizons_id} ok`);
      } catch (e) {
        log(`  ${m.id.padEnd(22)} horizons FAILED (${e.message}) -> estimate`);
        pos = null;
      }
    }
    if (!pos && m.estimate) pos = estimatePosition(m, out, earthHelioKm, moonHelioKm);
    if (!pos) { log(`  ${m.id} has no position!`); continue; }
    // derived quantities
    const helioKm = pos.helio.map((x) => x * AU_KM);
    const dSun = norm(helioKm), dEarth = norm(sub(helioKm, earthHelioKm));
    pos.dist_sun_km = Math.round(dSun);
    pos.dist_earth_km = Math.round(dEarth);
    pos.light_time_s = +(dEarth / C_KMS).toFixed(1);
    out.missions.push({ ...m, position: pos });
  }

  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out, null, 1));
  const est = out.missions.filter((m) => m.position.method !== 'horizons').length;
  log(`\nWrote ${path.relative(ROOT, OUT)}: ${out.missions.length} missions (${out.missions.length - est} Horizons, ${est} estimated), data as of ${out.asOf}`);
}

// Trails must not start before launch (+3 days for Horizons coverage).
function clampStart(m, start) {
  return m.launch_date && m.launch_date >= addDays(start, -3) ? addDays(m.launch_date, 3) : start;
}

function fmtCal(d) {
  const [y, mo, da] = d.split('-');
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+mo - 1];
  return `${y}-${M}-${da} 00:00`;
}

async function horizonsPosition(m, earthHelioKm, moonHelioKm) {
  const id = m.horizons_id;
  const now = await horizons(id, '500@10', asOf, addDays(asOf, 1), '1d');
  const helioKm = now[0].xyz;
  const pos = { method: 'horizons', horizons_id: id, epoch: now[0].date, helio: toAU(helioKm) };
  const sys = m.system; // 'earth' | 'moon' | undefined
  if (sys === 'earth' || sys === 'moon') {
    pos.geo = round(sub(helioKm, earthHelioKm), 0);
    if (sys === 'earth') {
      try {
        const tr = await horizons(id, '500@399', clampStart(m, addDays(asOf, -180)), asOf, '3d');
        pos.geoTrail = tr.map((p) => round(p.xyz, 0));
        pos.geoTrailStepDays = 3;
      } catch { /* trail optional */ }
    } else {
      pos.moonRel = round(sub(helioKm, moonHelioKm), 1);
      pos.altitude_km = Math.round(norm(pos.moonRel) - 1737.4);
    }
  } else {
    const days = m.trail_days ?? 360;
    const step = Math.max(1, Math.round(days / 90));
    const startOk = clampStart(m, addDays(asOf, -days));
    try {
      const tr = await horizons(id, '500@10', startOk, asOf, `${step}d`);
      pos.trail = tr.map((p) => toAU(p.xyz));
    } catch { /* trail optional */ }
  }
  await sleep(150);
  return pos;
}

// Approximate positions for probes without public ephemeris.
function estimatePosition(m, out, earthHelioKm, moonHelioKm) {
  const e = m.estimate;
  const pos = { method: 'estimated', note_zh: e.note_zh };
  let anchor;
  if (e.body === 'L1' || e.body === 'L2') {
    // Sun–Earth Lagrange point ~1.5 million km from Earth along the Sun–Earth line
    const k = (e.body === 'L2' ? 1 : -1) * 1.5e6 / norm(earthHelioKm);
    anchor = earthHelioKm.map((x) => (x * (1 + k)) / AU_KM);
  } else if (e.body === 'moon') anchor = out.bodies.moon.helio;
  else if (out.bodies[e.body]) anchor = out.bodies[e.body].helio;
  else if (out.small[e.body]) anchor = out.small[e.body].helio;
  else throw new Error(`unknown estimate body ${e.body} for ${m.id}`);
  const offKm = e.offset_km ?? [0, 0, 0];
  let helioKm = anchor.map((x, i) => x * AU_KM + offKm[i]);
  if (e.body === 'moon') {
    // moonRel: direction in Earth→Moon frame. 'farside' = pointing away from Earth, 'orbit' = side-on.
    const em = sub(moonHelioKm, earthHelioKm), u = em.map((x) => x / norm(em));
    const r = 1737.4 + (e.altitude_km ?? 0);
    let dir = u;
    if (e.side === 'orbit') dir = [-u[1], u[0], 0].map((x) => x / Math.hypot(u[0], u[1]));
    if (e.side === 'L2') dir = u;
    const rel = dir.map((x) => x * (e.side === 'L2' ? 65000 : r));
    pos.moonRel = round(rel, 1);
    pos.altitude_km = e.altitude_km ?? 0;
    helioKm = moonHelioKm.map((x, i) => x + rel[i]);
  }
  pos.helio = toAU(helioKm);
  if (m.system === 'earth' || m.system === 'moon') pos.geo = round(sub(helioKm, earthHelioKm), 0);
  return pos;
}

main().catch((e) => { console.error(e); process.exit(1); });
