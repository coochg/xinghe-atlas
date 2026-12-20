#!/usr/bin/env node
// Sync spacecraft & planet positions from JPL Horizons and write public/data/spacecraft.json.
//
//   node scripts/sync.mjs            -> fetch fresh positions (needs internet)
//   node scripts/sync.mjs --offline  -> only re-merge data/missions.json edits, keep cached positions
//   node scripts/sync.mjs --date 2026-12-13  -> positions for a specific UTC date
//
// Hand-edited facts live in data/missions.json and data/bodies.json (body info cards).
// This script never edits those files. Small-body orbits/sizes in the cards are refreshed
// from the JPL SBDB API (fields listed in each card's sbdb.auto); --offline reuses the last
// fetched values, and a card's sbdb.fallback is used if SBDB was never reached.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MISSIONS = path.join(ROOT, 'data/missions.json');
const BODY_CARDS = path.join(ROOT, 'data/bodies.json');
const SBDB_API = 'https://ssd-api.jpl.nasa.gov/sbdb.api';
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
// Small bodies that are mission targets (shown as small markers). `body` = card id in data/bodies.json.
const SMALL = [
  { key: 'kamooalewa', id: '469219;', name_zh: '卡莫奥阿莱瓦 (2016 HO3)', body: 'kamooalewa' },
  { key: 'didymos', id: '20065803', name_zh: '迪蒂莫斯双小行星', body: 'didymos' },
  { key: 'apophis', id: '99942;', name_zh: '阿波菲斯 (99942)', body: 'apophis' },
  { key: 'arrokoth', id: '486958;', name_zh: '阿罗科斯 (486958)', body: 'arrokoth' },
  { key: 'psyche', id: '16;', name_zh: '灵神星 (16)', body: 'psyche' },
  { key: 'ky26', id: 'DES=1998 KY26;', name_zh: '1998 KY26', body: 'ky26' },
  { key: 'ceres', id: '1;', name_zh: '谷神星', body: 'ceres' },
  // Lucy's next Trojan target (flyby 2027-08); stands in for the Jupiter Trojans card.
  { key: 'eurybates', id: '3548;', name_zh: '尤里巴特斯 · 特洛伊群', body: 'trojans' },
];

// Moons that have body cards: drawn near their planet (true direction, schematic distance).
const MOONS = [
  { key: 'phobos', id: '401', parent: 'mars', center: '500@499' },
  { key: 'europa', id: '502', parent: 'jupiter', center: '500@599' },
  { key: 'ganymede', id: '503', parent: 'jupiter', center: '500@599' },
  { key: 'callisto', id: '504', parent: 'jupiter', center: '500@599' },
  { key: 'titan', id: '606', parent: 'saturn', center: '500@699' },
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

// JPL SBDB: orbit (a AU, e, i deg to the ecliptic, period days) + physical parameters.
async function sbdb(sstr) {
  const p = new URLSearchParams({ sstr, 'phys-par': '1', 'full-prec': '1' });
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${SBDB_API}?${p}`);
      if (!res.ok) throw new Error(`SBDB HTTP ${res.status}`);
      const j = await res.json();
      if (!j.orbit) throw new Error(j.message || 'no orbit');
      const el = Object.fromEntries(j.orbit.elements.map((e) => [e.name, +e.value]));
      const ph = Object.fromEntries((j.phys_par ?? []).map((x) => [x.name, x.value]));
      const num = (v) => (v == null || v === '' || isNaN(+v) ? undefined : +v);
      return {
        a: el.a, e: el.e, i: el.i, per_d: el.per,
        diameter_km: num(ph.diameter), rot_h: num(ph.rot_per),
        neo: !!j.object.neo, pha: !!j.object.pha, class: j.object.orbit_class?.name,
        fullname: j.object.fullname, epoch_jd: +j.orbit.epoch,
      };
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(1500 * attempt);
    }
  }
}

// Body info cards: hand-edited data/bodies.json + SBDB values for the fields in sbdb.auto.
async function buildBodyInfo(prevInfo, log) {
  const cards = JSON.parse(await fs.readFile(BODY_CARDS, 'utf8'));
  const prevById = new Map((prevInfo?.bodies ?? []).map((b) => [b.id, b]));
  const fetchedAt = new Date().toISOString();
  const resolve = async (sstr, auto, fallback, prev) => {
    let got = null, method = 'fallback', at = null;
    if (!OFFLINE) {
      try { got = await sbdb(sstr); method = 'sbdb'; at = fetchedAt; await sleep(200); }
      catch (e) { log(`  sbdb ${sstr} FAILED (${e.message}) -> ${prev ? 'previous value' : 'fallback'}`); }
    }
    if (!got && prev?.method === 'sbdb') { got = prev.values; method = 'sbdb'; at = prev.fetchedAt; }
    const values = { ...fallback };
    const autoUsed = [];
    if (got) {
      const fieldOf = { a: ['a'], e: ['e'], i: ['i'], per: ['per_d'], diameter: ['diameter_km'], rot: ['rot_h'], neo: ['neo'], pha: ['pha'] };
      for (const f of auto) for (const k of fieldOf[f] ?? []) if (got[k] !== undefined) { values[k] = got[k]; autoUsed.push(f); }
      for (const k of ['class', 'fullname', 'epoch_jd']) if (got[k] !== undefined) values[k] = got[k];
    }
    return { sstr, method: got ? method : 'fallback', fetchedAt: got ? at : null, auto: [...new Set(autoUsed)], values };
  };
  const out = [];
  for (const card of cards.bodies) {
    const b = structuredClone(card);
    const prev = prevById.get(b.id);
    if (b.sbdb) {
      b.sbdb = { ...(await resolve(b.sbdb.sstr, b.sbdb.auto ?? [], b.sbdb.fallback ?? {}, prev?.sbdb)), url: `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(b.sbdb.sstr)}` };
      log(`  card ${b.id.padEnd(12)} sbdb ${b.sbdb.method}${b.sbdb.auto.length ? ' (' + b.sbdb.auto.join(',') + ')' : ''}`);
    }
    if (b.targets) {
      for (const [k, t] of b.targets.entries()) {
        if (!t.sbdb) continue;
        const r = await resolve(t.sbdb, ['diameter'], t.fallback ?? {}, prev?.targets?.[k]?.sbdbData);
        t.sbdbData = r;
      }
      log(`  card ${b.id.padEnd(12)} ${b.targets.length} targets`);
    }
    out.push(b);
  }
  return { reviewedAt: cards.reviewedAt, bodies: out };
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
    bodies: {}, small: {}, moons: {}, moonOrbit: [], bodyInfo: null, missions: [],
  };

  const log = (...a) => console.log(...a);
  if (OFFLINE) {
    Object.assign(out, { bodies: prev.bodies, small: prev.small, moons: prev.moons ?? {}, moonOrbit: prev.moonOrbit });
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
    for (const m of MOONS) {
      try {
        const v = await horizons(m.id, m.center, t0, t1, '1d');
        out.moons[m.key] = { id: m.id, parent: m.parent, rel_km: round(v[0].xyz, 0) };
        log(`  moon ${m.key.padEnd(9)} ok`);
      } catch (e) { log(`  moon ${m.key} FAILED: ${e.message}`); }
    }
    for (const s of SMALL) {
      try {
        const v = await horizons(s.id, '500@10', t0, t1, '1d');
        const tr = await horizons(s.id, '500@10', addDays(asOf, -400), asOf, '10d');
        out.small[s.key] = { id: s.id.replace(';', '').replace('DES=', ''), name_zh: s.name_zh, body: s.body, helio: toAU(v[0].xyz), trail: tr.map((p) => toAU(p.xyz)) };
        log(`  small ${s.key.padEnd(10)} ok`);
      } catch (e) { log(`  small ${s.key} FAILED: ${e.message}`); }
    }
  }

  // Offline: keep cached small-body positions but pick up `body` links / names edited in SMALL.
  for (const s of SMALL) if (out.small[s.key]) Object.assign(out.small[s.key], { name_zh: s.name_zh, body: s.body });

  log('Body info cards (data/bodies.json + JPL SBDB)…');
  out.bodyInfo = await buildBodyInfo(prev?.bodyInfo, log);
  const cardIds = new Set(out.bodyInfo.bodies.map((b) => b.id));
  for (const m of manual.missions) for (const t of [m.target_body ?? []].flat()) if (!cardIds.has(t)) log(`  WARNING ${m.id}: target_body ${t} has no card`);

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
