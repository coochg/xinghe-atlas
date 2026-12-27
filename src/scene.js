// Three.js scene: heliocentric solar-system view + Earth–Moon system view.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { belt, canvasTex, corona, globe, skyDome, stars, tickTextureFades } from './materials.js';

const AU_SCALE = 30;
// Ambient camera drift. Speed is OrbitControls units (2.0 = one turn per 30 s); 0.4 is one turn per ~150 s.
const AUTO_ROTATE_SPEED = 0.4;
const LABEL_EVAL_MS = 250;        // declutter at most 4x per second, not every frame
const AUTO_ROTATE_IDLE_MS = 8000;  // resume after this long without interaction          // display units per sqrt(AU)
const MOON_SHOW_DIST = 80;        // moons (schematic) appear once the camera is this close to their planet
const KM_SCALE = 0.12;        // display units per sqrt(km) in the Earth–Moon view

// Heliocentric ecliptic (x,y,z) -> three.js (x, z, -y), radial distance compressed by sqrt.
function mapAU([x, y, z]) {
  const r = Math.hypot(x, y, z) || 1e-9;
  const s = (AU_SCALE * Math.sqrt(r)) / r;
  return new THREE.Vector3(x * s, z * s, -y * s);
}
function mapKM([x, y, z]) {
  const r = Math.hypot(x, y, z) || 1e-9;
  const s = (KM_SCALE * Math.sqrt(r)) / r;
  return new THREE.Vector3(x * s, z * s, -y * s);
}
const dirOf = ([x, y, z]) => new THREE.Vector3(x, z, -y).normalize();

// JPL approximate Keplerian elements (J2000): a, e, I, L, varpi, Omega
const ELEMENTS = {
  mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
  venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
  earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0],
  mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
  jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
  saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
  uranus: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503],
  neptune: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
  pluto: [39.48211675, 0.2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684],
};
const PLANETS = {
  mercury: { zh: '水星', r: 0.35, color: 0xb7a89a },
  venus: { zh: '金星', r: 0.55, color: 0xf3cf8e },
  earth: { zh: '地球', r: 0.62, color: 0x3d8bff },
  mars: { zh: '火星', r: 0.46, color: 0xff6a3d },
  jupiter: { zh: '木星', r: 1.45, color: 0xe3b98a },
  saturn: { zh: '土星', r: 1.2, color: 0xead19b },
  uranus: { zh: '天王星', r: 0.9, color: 0x8fe3ea },
  neptune: { zh: '海王星', r: 0.9, color: 0x4f7dff },
  pluto: { zh: '冥王星', r: 0.25, color: 0xc9b39b },
};

function orbitPoints(el, n = 512) {
  const [a, e, I, , varpi, Om] = el.map((v, i) => (i >= 2 ? (v * Math.PI) / 180 : v));
  const w = varpi - Om;
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(Om), sO = Math.sin(Om), cI = Math.cos(I), sI = Math.sin(I);
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const E = (k / n) * Math.PI * 2;
    const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
    pts.push([
      (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
      (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
      sw * sI * xp + cw * sI * yp,
    ]);
  }
  return pts;
}

// ---------- textures ----------
const glowTex = canvasTex(256, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.15, 'rgba(255,255,255,.6)');
  gr.addColorStop(0.4, 'rgba(255,255,255,.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});
const probeTex = canvasTex(128, (g) => {
  g.translate(64,64); g.rotate(Math.PI/4);
  g.fillStyle = '#79f5da'; g.strokeStyle = '#06202c'; g.lineWidth = 10;
  g.beginPath(); g.roundRect(-34,-34,68,68,10); g.stroke(); g.fill();
  g.strokeStyle = '#e2fff8'; g.lineWidth = 6; g.stroke();
});
const estTex = canvasTex(128, (g) => {
  g.fillStyle = '#271e16'; g.strokeStyle = '#ffd181'; g.lineWidth = 12;
  g.beginPath(); g.arc(64,64,46,0,2*Math.PI); g.fill(); g.setLineDash([25,11]); g.stroke();
  g.fillStyle = '#ffd181'; g.beginPath(); g.arc(64,64,18,0,2*Math.PI); g.fill();
});
const ringTex = canvasTex(256, (g, s) => {
  const c = s / 2;
  g.strokeStyle = '#fff'; g.lineWidth = 5;
  for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(c, c, s / 2 - 10, i * Math.PI / 2 + 0.25, i * Math.PI / 2 + Math.PI / 2 - 0.25); g.stroke(); }
  g.lineWidth = 2; g.beginPath(); g.arc(c, c, s / 2 - 34, 0, Math.PI * 2); g.stroke();
});
function fadingLine(points3, color, opacityHead = 1, opacityTail = 0.05, closed = false) {
  const geo = new THREE.BufferGeometry().setFromPoints(points3);
  const n = points3.length, cols = new Float32Array(n * 4), c = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 1;
    const a = closed ? opacityHead : opacityTail + (opacityHead - opacityTail) * t * t;
    cols.set([c.r, c.g, c.b, a], i * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 4));
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
}

export class SpaceScene {
  constructor(container, labelsEl, data, handlers) {
    this.data = data;
    this.handlers = handlers;
    this.view = 'solar';
    this.probeObjs = new Map();     // id -> { solar: sprite|null, earth: sprite|null, mission }
    this.bodyObjs = [];             // tappable bodies: { id (card id), obj, view, r (world radius, 0 = point) }
    this.labels = [];
    this.showLabels = true;
    this.selected = null;
    this.hovered = null;
    this.clock = new THREE.Clock();

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(THREE.MathUtils.clamp(window.devicePixelRatio, 1.5, 2));
    r.setSize(innerWidth, innerHeight);

    container.appendChild(r.domElement);
    this.labelsEl = labelsEl;
    this.mapControls = document.querySelectorAll('.topbar,.view-switch,.mbar,.legend,.hud-bottom,.zoom,.map-note,.body-pill');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.01, 20000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.55, zoomSpeed: 1.0, panSpeed: 0.8, minDistance: 0.6, maxDistance: 2400, autoRotateSpeed: AUTO_ROTATE_SPEED, zoomToCursor: true });
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    // Ambient motion: the camera slowly orbits by default. Any interaction pauses it at once and
    // it eases back in after AUTO_ROTATE_IDLE_MS idle. Orbital positions never move: they stay at
    // the data date. prefers-reduced-motion turns all ambient motion off.
    const rm = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduceMotion = rm.matches;
    this.autoRotateWanted = !this.reduceMotion;
    this.lastInteraction = -Infinity; this.dragging = false; this.autoK = 0;
    rm.addEventListener?.('change', (e) => { this.reduceMotion = e.matches; if (e.matches) this.setAutoRotate(false); this.handlers.onAutoRotate?.(this.autoRotateWanted); });
    this.controls.addEventListener('start', () => { this.dragging = true; this.noteInteraction(); });
    this.controls.addEventListener('end', () => { this.dragging = false; this.noteInteraction(); });
    this.setInsets(0, 0); this.shift = 0; this.shiftY = 0; this.frame = 0;

    this.solar = new THREE.Group();
    this.earthSys = new THREE.Group();
    this.scene.add(this.solar, this.earthSys);

    this.buildSolar();
    this.buildEarthSystem();

    this.selRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: 0x74efd4, transparent: true, depthTest: false, sizeAttenuation: false, blending: THREE.AdditiveBlending }));
    this.selRing.scale.setScalar(0.075); this.selRing.visible = false; this.selRing.renderOrder = 10;
    this.scene.add(this.selRing);

    this.bindEvents();
    this.setView('solar', false);
  }

  start() {
    // Finish the routed, interactive view before releasing the loading screen.
    this.animate();
    if (!this.renderer.info.render.calls || this.renderer.getContext().isContextLost()) {
      throw new Error('星图绘制失败');
    }
    this.renderer.setAnimationLoop(this.animate.bind(this));
  }

  addBackdrop() {
    this.sky = skyDome();
    this.stars = stars();
    this.scene.add(this.sky, this.stars);
    this.belt = belt(AU_SCALE);
    this.solar.add(this.belt);
  }

  // ---------- builders ----------
  addLabel(parent, text, cls, onClick, html = false) {
    const el = document.createElement(onClick && cls === 'cluster' ? 'button' : 'div');
    el.className = `lbl ${cls} hidden`;
    if (html) el.innerHTML = text; else el.textContent = text;
    if (onClick) el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    const o = new THREE.Object3D();
    o.element = el;
    this.labelsEl.appendChild(el);
    parent.add(o);
    this.labels.push(o);
    return o;
  }

  // A tappable body (opens its info card); its label is picked like a probe label.
  addBody(id, obj, view, r, label) {
    this.bodyObjs.push({ id, obj, view, r });
    if (label) label.userData.body = id;
  }

  makeProbeSprite(m, est) {
    const col = est ? 0xffc26b : 0x57ffda;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: est ? estTex : probeTex, transparent: true, depthTest: false, sizeAttenuation: false }));
    s.renderOrder = 5;
    s.userData = { id: m.id, phase: Math.random() * 6 };
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, depthTest: false, sizeAttenuation: false, blending: THREE.AdditiveBlending, opacity: 0.32 }));
    halo.scale.setScalar(2.4);
    halo.raycast = () => {};
    s.add(halo);
    return s;
  }

  buildSolar() {
    const d = this.data, G = this.solar;
    // Sun
    const sun = this.sun = globe('sun', 4.45, new THREE.Vector3(), 0xffaa55);
    G.add(sun);
    this.sunGlow = corona();
    sun.add(this.sunGlow);
    this.addBody('sun', sun, 'solar', 4.45, this.addLabel(sun, '太阳', 'planet sun'));

    // ecliptic grid rings
    for (const au of [5, 10, 30, 50, 100, 150]) {
      const pts = [];
      for (let k = 0; k <= 256; k++) { const a = (k / 256) * Math.PI * 2; pts.push(mapAU([Math.cos(a) * au, Math.sin(a) * au, 0])); }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0x709bc9, dashSize: 1.2, gapSize: 1.6, transparent: true, opacity: au >= 50 ? 0.23 : 0.14 }));
      line.computeLineDistances();
      G.add(line);
      if (au >= 5) { const lb = new THREE.Object3D(); lb.position.copy(mapAU([au, 0, 0])); G.add(lb); this.addLabel(lb, `${au} AU`, 'small ring'); }
    }

    // planets + fading orbits
    this.planetMeshes = {}; this.planetLabels = {};
    for (const [key, p] of Object.entries(PLANETS)) {
      const b = d.bodies[key];
      if (!b) continue;
      const pos = mapAU(b.helio);
      const mesh = globe(key, p.r * 2.55, pos.clone().negate(), p.color);
      mesh.position.copy(pos);
      mesh.rotation.z = 0.25;
      G.add(mesh);
      this.planetMeshes[key] = mesh;
      const atm = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: p.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.35 }));
      atm.scale.setScalar(p.r * 10); mesh.add(atm);
      if (key === 'saturn') {
        const ring = new THREE.Mesh(new THREE.RingGeometry(3.7, 6.8, 96), new THREE.MeshBasicMaterial({ color: 0xd9c08e, side: THREE.DoubleSide, transparent: true, opacity: 0.55 }));
        ring.rotation.x = Math.PI / 2 - 0.47; mesh.add(ring);
      }
      this.planetLabels[key] = this.addLabel(mesh, p.zh, 'planet');
      this.addBody(key, mesh, 'solar', p.r * 2.55, this.planetLabels[key]);
      // orbit with brightness fading behind the planet
      const pts = orbitPoints(ELEMENTS[key]);
      let best = 0, bd = Infinity;
      pts.forEach((q, i) => { const dd = Math.hypot(q[0] - b.helio[0], q[1] - b.helio[1], q[2] - b.helio[2]); if (dd < bd) { bd = dd; best = i; } });
      const ordered = [...pts.slice(best + 1), ...pts.slice(0, best + 1)].map(mapAU);
      ordered.push(pos.clone());
      G.add(fadingLine(ordered, key === 'pluto' ? 0x617ba4 : 0xb4d1ff, 0.68, 0.21));
    }

    // small-body targets
    for (const [key, s] of Object.entries(d.small || {})) {
      const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xb0b0b0, transparent: true, sizeAttenuation: false, depthWrite: false }));
      o.scale.setScalar(0.012); o.position.copy(mapAU(s.helio)); G.add(o);
      this.addBody(s.body ?? key, o, 'solar', 0, this.addLabel(o, s.name_zh, 'small'));
      if (s.trail?.length) { const t = fadingLine(s.trail.map(mapAU), 0xa6b5ce, 0.18, 0.0); t.userData.trail = true; G.add(t); }
    }

    // probes; cluster those within ~0.03 AU of a planet on a small ring around it
    const clusters = {};
    this.clusterRBy = {};
    const missions = d.missions;
    for (const m of missions) {
      const h = m.position.helio;
      let near = null;
      if (m.system === 'earth' || m.system === 'moon') near = 'earth';
      else for (const k of Object.keys(PLANETS)) {
        const b = d.bodies[k].helio;
        if (Math.hypot(h[0] - b[0], h[1] - b[1], h[2] - b[2]) < 0.03) { near = k; break; }
      }
      if (near) (clusters[near] ??= []).push(m);
      else this.placeSolarProbe(m, mapAU(h));
    }
    this.clusterLabels = [];
    for (const [k, list] of Object.entries(clusters)) {
      const b = d.bodies[k].helio, pm = this.planetMeshes[k];
      const ang = (m) => { const h = m.position.helio; return Math.atan2(h[1] - b[1], h[0] - b[0]); };
      list.sort((a, c) => ang(a) - ang(c));
      const R = PLANETS[k].r * 3.6 + 1.4 + Math.sqrt(list.length) * 0.46;
      this._clusterR = R;
      list.forEach((m, i) => {
        const a = ang(list[0]) + (i / list.length) * Math.PI * 2;
        const p = pm.position.clone().add(new THREE.Vector3(Math.cos(a) * R, (i % 2 ? 0.035 : -0.035) * R, -Math.sin(a) * R));
        this.placeSolarProbe(m, p, k);
      });
      const ringPts = [];
      for (let j = 0; j <= 96; j++) { const a = (j / 96) * Math.PI * 2; ringPts.push(pm.position.clone().add(new THREE.Vector3(Math.cos(a) * R, 0, -Math.sin(a) * R))); }
      const cl = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ringPts), new THREE.LineBasicMaterial({ color: 0x74efd4, transparent: true, opacity: 0.18 }));
      G.add(cl);
      const anchor = new THREE.Object3D(); anchor.position.copy(pm.position); G.add(anchor);
      const txt = `<b>${PLANETS[k].zh}</b><span>${list.length}</span>`;
      const lb = this.addLabel(anchor, txt, 'cluster', () => {
        if (k === 'earth') this.handlers.onView('earth'); else this.flyTo(pm.position, this.frameDist(k));
        this.handlers.onCluster?.(k);
      }, true);
      lb.element.title = `${PLANETS[k].zh}附近 ${list.length} 个探测器`;
      lb.userData.cluster = { pos: pm.position, R }; lb.userData.replaces = this.planetLabels[k];
      this.clusterLabels.push(lb);
      this.clusterRBy[k] = R;
    }
    this.buildMoons();
  }

  // Moons that have body cards, around their planet: true direction from Horizons (planet-relative,
  // projected onto the ecliptic so they never hide behind the disc), schematic distance on their own
  // ring just outside the probe ring (or outside Saturn's rings), innermost moon first. Shown only when
  // the camera is near the planet (see MOON_SHOW_DIST); tapping one opens its card.
  buildMoons() {
    const d = this.data, cards = new Map((d.bodyInfo?.bodies ?? []).map((b) => [b.id, b]));
    const byParent = {};
    for (const b of cards.values()) if (b.type === 'moon' && b.parent && this.planetMeshes[b.parent]) (byParent[b.parent] ??= []).push(b);
    this.moonObjs = []; this.moonOuterBy = {};
    for (const [k, list] of Object.entries(byParent)) {
      const pm = this.planetMeshes[k], rp = pm.userData.radius;
      const dist = (b) => Math.hypot(...(d.moons?.[b.id]?.rel_km ?? [0, 0, 0])) || 1e9 + list.indexOf(b);
      list.sort((a, b) => dist(a) - dist(b));
      const inner = Math.max(this.clusterRBy[k] ? this.clusterRBy[k] * 1.15 : rp * 1.6, k === 'saturn' ? 6.8 * 1.12 : 0);  // clear of probe ring / Saturn's rings
      const outer = inner + 1.1 * (list.length - 1);
      this.moonOuterBy[k] = outer;
      list.forEach((b, i) => {
        const rel = d.moons?.[b.id]?.rel_km;
        const a = (i / list.length) * Math.PI * 2 + 0.6;                        // offline fallback: fixed angles
        const dir = rel ? dirOf([rel[0], rel[1], 0]) : new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
        const r = list.length === 1 ? (inner + outer) / 2 : inner + ((outer - inner) * i) / (list.length - 1);
        const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(b.tint ?? '#d8d0c0'), transparent: true, sizeAttenuation: false, depthWrite: false, depthTest: false }));
        o.scale.setScalar(0.026); o.renderOrder = 4;
        o.position.copy(pm.position).add(dir.multiplyScalar(r));
        o.visible = false;
        this.solar.add(o);
        const lbl = this.addLabel(o, b.name_zh.replace(/（.*）/, ''), 'small moon');
        lbl.userData.moonOf = pm;
        this.addBody(b.id, o, 'solar', 0, lbl);
        this.bodyObjs[this.bodyObjs.length - 1].moonOf = k;
        this.moonObjs.push({ o, pm });
      });
    }
  }

  placeSolarProbe(m, pos, cluster = null) {
    const est = m.position.method !== 'horizons';
    const s = this.makeProbeSprite(m, est);
    s.position.copy(pos);
    s.userData.cluster = cluster;
    s.userData.clusterR = cluster ? this._clusterR : 0;
    this.solar.add(s);
    const lbl = this.addLabel(s, m.name_zh, '', () => this.handlers.onSelect(m.id));
    lbl.userData.probe = m.id; lbl.userData.view = 'solar'; lbl.userData.cluster = cluster;
    const rec = this.probeObjs.get(m.id) ?? { mission: m };
    rec.solar = s; rec.solarLabel = lbl;
    this.probeObjs.set(m.id, rec);
    if (!cluster && m.position.trail?.length > 1) {
      const pts = m.position.trail.map(mapAU); pts.push(pos.clone());
      // Smooth the coarse daily samples, especially around Parker's perihelion.
      const path = new THREE.CatmullRomCurve3(pts).getPoints(pts.length * 6);
      const t = fadingLine(path, 0x73dfd1, 0.36, 0.01);
      t.userData.trail = true;
      this.solar.add(t);
    }
  }

  buildEarthSystem() {
    const d = this.data, G = this.earthSys;
    const sunDir = dirOf(d.bodies.earth.helio.map((x) => -x));
    const earth = globe('earth', 10, sunDir, 0x61abff);
    earth.rotation.z = 0.41;
    G.add(earth); this.emEarth = earth;
    const atm = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x4aa0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 }));
    atm.scale.setScalar(48); earth.add(atm);
    this.addBody('earth', earth, 'earth', 10, this.addLabel(earth, '地球', 'planet'));
    const arrowEnd = new THREE.Object3D(); arrowEnd.position.copy(sunDir.clone().multiplyScalar(175)); G.add(arrowEnd);
    G.add(fadingLine([new THREE.Vector3(), sunDir.clone().multiplyScalar(175)], 0xffcf6b, 0.6, 0.0));
    this.addLabel(arrowEnd, '→ 太阳方向', 'dir');
    // L1 / L2 markers (1.5 million km along the Sun line)
    for (const [nm, sign, grp, card] of [['日地 L1', 1, '日地L1', 'sel1'], ['日地 L2', -1, '日地L2', 'sel2']]) {
      const o = new THREE.Object3D(); o.position.copy(sunDir.clone().multiplyScalar(sign * KM_SCALE * Math.sqrt(1.5e6))); G.add(o);
      this.addBody(card, o, 'earth', 0);
      const n = d.missions.filter((m) => m.group === grp).length;
      const lb = this.addLabel(o, `<b>${nm}</b><span>${n}</span>`, 'cluster', () => { this.flyTo(o.position, 75); this.handlers.onCluster?.(card); }, true);
      lb.userData.cluster = { pos: o.position, R: 22 };
    }
    // distance rings
    for (const km of [1e5, 384400, 1e6, 1.5e6]) {
      const R = KM_SCALE * Math.sqrt(km), pts = [];
      for (let k = 0; k <= 160; k++) { const a = (k / 160) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R)); }
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0x709bc9, dashSize: 1, gapSize: 1.4, transparent: true, opacity: 0.3 }));
      l.computeLineDistances(); G.add(l);
      const lb = new THREE.Object3D(); lb.position.set(R, 0, 0); G.add(lb);
      this.addLabel(lb, km >= 1e6 ? `${km / 1e6} 百万公里` : `${Math.round(km / 1e4)} 万公里`, 'small ring');
    }
    // Moon + its orbit
    const moonPos = mapKM(d.bodies.moon.geo);
    const moon = globe('moon', 2.35, sunDir, 0xd8dfed);
    moon.position.copy(moonPos); G.add(moon); this.emMoon = moon;
    const moonLbl = this.addLabel(moon, '月球', 'planet');
    this.addBody('moon', moon, 'earth', 2.35, moonLbl);
    if (d.moonOrbit?.length) G.add(fadingLine(d.moonOrbit.map(mapKM), 0x9aa8c0, 0.7, 0.05, true));

    // probes
    const lunar = d.missions.filter((m) => m.system === 'moon').sort((a, b) => (a.position.altitude_km ?? 0) - (b.position.altitude_km ?? 0));
    lunar.forEach((m, i) => {
      const rel = m.position.moonRel ?? [0, 0, 1];
      const onSurface = (m.position.altitude_km ?? 1) <= 1;
      const R = onSurface ? 2.4 : 2.8 + i * 0.46;
      this.placeEarthProbe(m, moonPos.clone().add(dirOf(rel).multiplyScalar(R)), 'moon');
    });
    const ringPts = []; const RR = 2.8 + lunar.length * 0.46;
    for (let j = 0; j <= 96; j++) { const a = (j / 96) * Math.PI * 2; ringPts.push(moonPos.clone().add(new THREE.Vector3(Math.cos(a) * RR, 0, Math.sin(a) * RR))); }
    G.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ringPts), new THREE.LineBasicMaterial({ color: 0x74efd4, transparent: true, opacity: 0.12 })));
    const ma = new THREE.Object3D(); ma.position.copy(moonPos); G.add(ma);
    const mc = this.addLabel(ma, `<b>月球</b><span>${lunar.length}</span>`, 'cluster', () => { this.flyTo(moonPos, RR * 3.2); this.handlers.onCluster?.('moon'); }, true);
    this.emMoonRingR = RR;
    mc.userData.cluster = { pos: moonPos, R: RR * 1.3 }; mc.userData.replaces = moonLbl;
    for (const m of d.missions.filter((x) => x.system === 'earth')) {
      const p = mapKM(m.position.geo);
      this.placeEarthProbe(m, p, null);
      if (m.position.geoTrail?.length > 1) {
        // rotate into the Sun–Earth rotating frame (ecliptic z axis, ~0.9856°/day) so halo orbits appear as loops around L1/L2
        const n = m.position.geoTrail.length, step = m.position.geoTrailStepDays ?? 3, w = (2 * Math.PI) / 365.256;
        const pts = m.position.geoTrail.map(([x, y, z], i) => {
          const a = w * step * (n - 1 - i), c = Math.cos(a), sn = Math.sin(a);
          return mapKM([x * c - y * sn, x * sn + y * c, z]);
        });
        pts.push(p.clone());
        const t = fadingLine(pts, 0x6ee5d7, 0.56, 0.012); t.userData.trail = true; G.add(t);
      }
    }
  }

  placeEarthProbe(m, pos, cluster) {
    const s = this.makeProbeSprite(m, m.position.method !== 'horizons');
    s.position.copy(pos); s.userData.cluster = cluster;
    this.earthSys.add(s);
    const lbl = this.addLabel(s, m.name_zh, '', () => this.handlers.onSelect(m.id));
    lbl.userData.probe = m.id; lbl.userData.view = 'earth'; lbl.userData.cluster = cluster;
    const rec = this.probeObjs.get(m.id) ?? { mission: m };
    rec.earth = s; rec.earthLabel = lbl;
    this.probeObjs.set(m.id, rec);
  }

  // ---------- interaction ----------
  bindEvents() {
    const onResize = () => {
      if (this.size && this.size[0] === innerWidth && this.size[1] === innerHeight) return;
      this.size = [innerWidth, innerHeight];
      this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this.labelsDue = 0;
    };
    addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    const el = this.renderer.domElement;
    el.addEventListener('wheel', () => { this.tween = null; this.noteInteraction(); }, { passive: true });
    let down = null;
    let touches = 0;
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { this.pointerPx = [e.clientX, e.clientY]; this.needPick = true; } });
    el.addEventListener('pointerdown', (e) => { touches++; down = touches === 1 ? [e.clientX, e.clientY, performance.now()] : null; this.tween = null; this.noteInteraction(); this.handlers.onInteract?.(); });
    const up = (e) => {
      touches = Math.max(0, touches - 1);
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > (e.pointerType === 'mouse' ? 5 : 10) || performance.now() - down[2] > 600) { down = null; return; }
      down = null;
      const hit = this.pick([e.clientX, e.clientY], e.pointerType === 'mouse' ? 16 : 28);
      if (hit) this.handlers.onSelect(hit);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', () => { touches = Math.max(0, touches - 1); down = null; });
    el.addEventListener('pointerleave', () => { this.pointerPx = null; this.setHover(null); });
  }

  // Screen-space pick: a visible probe label under the pointer, else the nearest marker within `radius` px.
  pick(px = this.pointerPx, radius = 16) {
    if (!px) return null;
    const [x, y] = px;
    for (const [id, r] of this.labelRects ?? []) if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) return id;
    let best = null, bd = radius;
    const v = new THREE.Vector3();
    for (const rec of this.probeObjs.values()) {
      const s = this.view === 'solar' ? rec.solar : rec.earth;
      if (!s) continue;
      s.getWorldPosition(v).project(this.camera);
      if (v.z > 1) continue;
      const d = Math.hypot((v.x + 1) / 2 * innerWidth + s.userData.ox - x, (1 - v.y) / 2 * innerHeight + s.userData.oy - y);
      if (d < bd) { bd = d; best = rec.mission.id; }
    }
    // A probe glyph right under the finger wins; otherwise a body disc (or point marker) under it.
    if (best && bd < radius * 0.5) return best;
    const pxw = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / innerHeight;
    const wp = new THREE.Vector3();
    let body = null, bb = Infinity;
    for (const b of this.bodyObjs) {
      if (b.view !== this.view || b.obj.visible === false) continue;
      b.obj.getWorldPosition(wp);
      const rpx = b.r ? b.r / (pxw * this.camera.position.distanceTo(wp)) : 0;
      wp.project(this.camera);
      if (wp.z > 1) continue;
      const d = Math.hypot((wp.x + 1) / 2 * innerWidth - x, (1 - wp.y) / 2 * innerHeight - y) - rpx;
      if (d < Math.max(6, radius * (rpx ? 0.4 : 0.8)) && d < bb) { bb = d; body = 'body:' + b.id; }
    }
    return body ?? best;
  }

  // Camera distance that frames a planet with its probe ring and its moon markers.
  frameDist(k) {
    const R = Math.max(this.clusterRBy?.[k] ?? 0, (this.moonOuterBy?.[k] ?? 0) + 0.6);
    return R ? Math.max(R * 3.7, this.fitDist(R * 1.3)) : null;
  }

  // Fly to the body a card describes (switching view if needed). Unknown ids (regions, moons not drawn) do nothing.
  focusBody(id) {
    // A schematic moon marker is used only when the body has no other object (the Moon keeps its Earth–Moon view).
    const moon = !this.bodyObjs.some((b) => b.id === id && !b.moonOf) && this.bodyObjs.find((b) => b.id === id && b.moonOf);
    if (moon) {
      if (this.view !== 'solar') this.handlers.onView('solar', true);
      const pm = this.planetMeshes[moon.moonOf];
      this.flyTo(pm.position, Math.min(MOON_SHOW_DIST * 0.9, this.frameDist(moon.moonOf) ?? 30));
      return true;
    }
    const cands = this.bodyObjs.filter((b) => b.id === id && !b.moonOf);
    const b = cands.find((c) => c.view === this.view) ?? cands[0];
    if (!b) return false;
    if (b.view !== this.view) this.handlers.onView(b.view, true);
    const pos = b.obj.getWorldPosition(new THREE.Vector3());
    let dist;
    if (b.view === 'earth') dist = id === 'moon' ? (this.emMoonRingR ?? 8) * 3.2 : id === 'earth' ? 60 : 75;
    else if (id === 'sun') dist = 46;
    else if (b.r) dist = this.frameDist(id) ?? Math.max(b.r * 9, 6);
    else dist = 14;
    this.flyTo(pos, dist);
    return true;
  }

  // Use the same projected centre for the markers, labels and touch picking.
  setInsets(left, right, top = 0, bottom = 0) {
    this.insets = { left, right, top, bottom };
    this.labelsDue = 0;
  }
  fitDist(R) {
    const w = Math.max(200, innerWidth - this.insets.left - this.insets.right), aspect = w / innerHeight;
    const vf = (this.camera.fov * Math.PI) / 360, hf = Math.atan(Math.tan(vf) * aspect);
    return R / Math.sin(Math.min(vf, hf));
  }

  setHover(id) {
    if (this.hovered === id) return;
    this.hovered = id;
    this.renderer.domElement.style.cursor = id ? 'pointer' : '';
    this.handlers.onHover?.(id, this.pointerPx);
  }

  overviewDistance() {
    const portrait = this.camera.aspect < 0.85;
    if (this.view === 'solar') return portrait ? this.fitDist(36.2) : Math.min(118, this.fitDist(56));
    return portrait ? this.fitDist(118) : Math.min(430, this.fitDist(185));
  }

  setView(view, animate = true) {
    this.view = view;
    this.solar.visible = view === 'solar';
    this.earthSys.visible = view === 'earth';

    // Frame the inner solar system (to the asteroid belt / Jupiter) or the L1–L2 span; portrait screens look more top-down.
    const portrait = this.camera.aspect < 0.85;
    const dir = view === 'earth' ? new THREE.Vector3(0.25, 0.85, 0.45)
      : portrait ? new THREE.Vector3(0.204, 0.813, 0.545) : new THREE.Vector3(0.136, 0.8, 0.585);
    this.flyTo(new THREE.Vector3(), this.overviewDistance(), animate, dir);
    this.labelsDue = 0;
    this.nameLimit = undefined;
    this.positionSelRing();
  }
  isInView(l) {

    let p = l.parent; while (p && p !== this.solar && p !== this.earthSys) p = p.parent;
    return (p === this.solar && this.view === 'solar') || (p === this.earthSys && this.view === 'earth');
  }

  resetView() {
    for (const l of this.labels) delete l.userData.dir;
    this.setView(this.view);
  }

  zoomBy(factor) {
    const ctl = this.controls;
    const dist = this.tween?.distance ?? ctl.getDistance();
    this.flyTo(ctl.target, THREE.MathUtils.clamp(dist * factor, ctl.minDistance, ctl.maxDistance));
    if (this.tween) this.tween.dur = .32;
  }

  flyTo(target, dist, animate = true, dir = null) {
    if (animate) this.noteInteraction();  // user-driven move (select, zoom, reset, view switch)
    const c = this.camera, ctl = this.controls;
    const fromPos = c.position.clone(), fromT = ctl.target.clone();
    const d = (dir ?? fromPos.clone().sub(fromT)).clone().normalize();
    if (d.lengthSq() === 0) d.set(0.3, 0.6, 0.7).normalize();
    const toT = target.clone(), toPos = toT.clone().add(d.multiplyScalar(dist));
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.tween = null; c.position.copy(toPos); ctl.target.copy(toT); ctl.update(); return; }
    this.tween = { t: 0, dur: 1.05, distance: dist, fromPos, fromT, toPos, toT };
  }

  select(id) {
    this.selected = id;
    const rec = id && this.probeObjs.get(id);
    if (!rec) { this.selRing.visible = false; this.refreshLabelClasses(); return; }
    const m = rec.mission;
    const want = (m.system === 'earth' || m.system === 'moon') ? 'earth' : 'solar';
    if (want !== this.view) this.handlers.onView(want, true);
    const s = want === 'solar' ? rec.solar : rec.earth;
    const dist = want === 'earth' ? (m.system === 'moon' ? 14 : 60) : (s.userData.cluster ? s.userData.clusterR * 3.2 : Math.max(18, s.position.length() * 0.35));
    this.flyTo(s.position, dist);
    this.positionSelRing();
    this.refreshLabelClasses();
  }

  positionSelRing() {
    const rec = this.selected && this.probeObjs.get(this.selected);
    const s = rec && (this.view === 'solar' ? rec.solar : rec.earth);
    this.selRing.visible = !!s;
    if (s) this.selRing.position.copy(s.position);
  }

  refreshLabelClasses() {
    for (const rec of this.probeObjs.values()) for (const l of [rec.solarLabel, rec.earthLabel]) if (l) l.element.classList.toggle('sel', rec.mission.id === this.selected);
  }

  setLabels(on) { this.showLabels = on; }
  setTrails(on) { this.scene.traverse((o) => { if (o.userData.trail) o.visible = on; }); }
  setAutoRotate(on) { this.autoRotateWanted = on; if (on) this.lastInteraction = -Infinity; }
  noteInteraction() { this.lastInteraction = performance.now(); this.autoK = 0; this.controls.autoRotate = false; }
  get autoRotating() { return this.controls.autoRotate; }

  // ---------- loop ----------
  animate() {
    const dt = Math.min(this.clock.getDelta(), 0.05), t = this.clock.elapsedTime;
    if (this.tween) {
      const tw = this.tween; tw.t += dt / tw.dur;
      const k = tw.t >= 1 ? 1 : (tw.t < 0.5 ? 4 * tw.t ** 3 : 1 - (-2 * tw.t + 2) ** 3 / 2);
      this.controls.target.lerpVectors(tw.fromT, tw.toT, k);
      // slight arc: interpolate in log-distance to make zooms feel natural
      const fromOff = tw.fromPos.clone().sub(tw.fromT), toOff = tw.toPos.clone().sub(tw.toT);
      const len = Math.exp(Math.log(fromOff.length() || 1) * (1 - k) + Math.log(toOff.length()) * k);
      const dir = fromOff.normalize().lerp(toOff.clone().normalize(), k).normalize();
      this.camera.position.copy(this.controls.target).add(dir.multiplyScalar(len));
      if (tw.t >= 1) this.tween = null;
    }
    // Auto-rotate: only when wanted, idle for AUTO_ROTATE_IDLE_MS, not dragging and not mid-flight; eases in.
    const idle = !this.dragging && !this.tween && performance.now() - this.lastInteraction > AUTO_ROTATE_IDLE_MS;
    const goal = this.autoRotateWanted && !this.reduceMotion && idle ? 1 : 0;
    this.autoK = goal ? Math.min(1, this.autoK + dt / 2.5) : 0;
    this.controls.autoRotate = this.autoK > 0;
    this.controls.autoRotateSpeed = AUTO_ROTATE_SPEED * this.autoK * this.autoK * (3 - 2 * this.autoK);
    this.controls.update(dt);
    tickTextureFades(this.reduceMotion);
    const still = this.reduceMotion, tm = still ? 0 : t;
    if (this.stars) {
      this.stars.userData.time.value = tm;
      this.belt.material.opacity = .32 * THREE.MathUtils.smoothstep(this.controls.getDistance(), 40, 100);
      this.sky.position.copy(this.camera.position);
      this.stars.position.copy(this.camera.position);
    }
    // Gentle corona "breathing": two slow incommensurate waves so it never looks like a metronome.
    const breath = Math.sin(tm * 0.7) * 0.7 + Math.sin(tm * 1.9 + 1) * 0.3;
    this.sunGlow.scale.setScalar(84 + breath * 3.2);
    this.sunGlow.material.opacity = 0.9 + breath * 0.1;
    if (!still) {
      this.sunGlow.material.rotation += dt * 0.012;
      this.sun.rotation.y += dt * .015;
      if (this.emEarth) this.emEarth.rotation.y += dt * 0.05;
      for (const m of Object.values(this.planetMeshes)) m.rotation.y += dt * 0.08;  // spin only; orbital position is fixed
      this.selRing.material.rotation -= dt * 0.8;
    }
    this.selRing.scale.setScalar((56 + Math.sin(tm * 3) * 3) / innerHeight);
    this.updateProjection(dt);
    if (this.moonObjs) for (const m of this.moonObjs) m.o.visible = this.view === 'solar' && this.camera.position.distanceTo(m.pm.position) < MOON_SHOW_DIST;
    this.camera.updateMatrixWorld();
    this.sizeMarkers(tm, dt);
    if (this.needPick && !this.tween) { this.needPick = false; this.setHover(this.pick()); }
    this.renderer.render(this.scene, this.camera);
    this.layoutLabels(dt);
    this.frame++;
  }

  updateProjection(dt) {
    const { left, right, top, bottom } = this.insets;
    const ease = (v, want) => !this.frame || this.reduceMotion || Math.abs(v - want) < .1
      ? want : v + (want - v) * Math.min(1, dt * 8);
    this.shift = ease(this.shift, (left - right) / 2);
    this.shiftY = ease(this.shiftY, (top - bottom) / 2);
    this.camera.setViewOffset(innerWidth, innerHeight, -this.shift, -this.shiftY, innerWidth, innerHeight);
  }

  sizeMarkers(t, dt = 1 / 60) {
    const v = new THREE.Vector3();
    const px = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / innerHeight;
    const planets = [], markers = [];
    const solar = this.view === 'solar';
    const bodies = solar ? Object.values(this.planetMeshes) : [this.emMoon];
    for (const m of bodies) {
      v.copy(m.position).project(this.camera);
      const r = m.userData.radius / (px * this.camera.position.distanceTo(m.position));
      if (v.z < 1 && r < 42) planets.push({x:v.x*innerWidth/2, y:v.y*innerHeight/2, r:r+1});
    }
    for (const [id,rec] of this.probeObjs) {
      const s = solar ? rec.solar : rec.earth;
      if (!s) continue;
      const cluster = s.userData.cluster;
      const crowded = cluster && this.camera.position.distanceTo(s.position) > (cluster === 'moon' ? 120 : 55);
      v.copy(s.position).project(this.camera);
      const x = v.x * innerWidth/2, y = v.y * innerHeight/2;
      const nearDisc = planets.some(p => Math.hypot(x-p.x,y-p.y) < p.r+16);
      const size = crowded ? (cluster === 'earth' || cluster === 'moon' ? 5.4 : 9) : nearDisc ? 11 : 15;
      markers.push({id,s,x,y,ox:0,oy:0,size,r:size*.41,cluster});
    }

    // Separate coincident glyphs in screen space without changing the 3D
    // positions. Anchor the planet rings first, then fit passing probes.
    // 同一参考点有多个标记时，先放选中项，让其余图标避开选中环的中心。
    markers.sort((a,b) => Number(b.id === this.selected)-Number(a.id === this.selected)
      || Number(!!b.cluster)-Number(!!a.cluster));
    const placed = [...planets];
    for (const m of markers) {
      if (m.id !== this.selected) {
        for (let step=0;step<6;step++) {
          let clear = true;
          for (const q of placed) {
            const dx = m.x+m.ox-q.x, dy = m.y+m.oy-q.y;
            const r = Math.max(m.r+q.r+1, q.selected ? 20 : 0);
            if (Math.abs(dx)>=r || Math.abs(dy)>=r) continue;
            const d = Math.hypot(dx,dy);
            if (d >= r-.01) continue;
            m.ox += d ? dx*(r-d)/d : r;
            m.oy += d ? dy*(r-d)/d : 0;
            clear = false;
          }
          if (clear) break;
        }
      }
      const limit = Math.max(1, Math.hypot(m.ox,m.oy)/20);
      m.ox /= limit; m.oy /= limit;
      // Ease glyph size and nudge so a marker never pops between sizes or jumps sideways
      // while the camera turns; it glides there over ~0.2 s instead.
      const s = m.s, ud = s.userData, k = ud.sz === undefined ? 1 : 1 - Math.exp(-dt * 10);
      ud.sz = ud.sz === undefined ? m.size : ud.sz + (m.size - ud.sz) * k;
      ud.sox = ud.sox === undefined ? m.ox : ud.sox + (m.ox - ud.sox) * k;
      ud.soy = ud.soy === undefined ? m.oy : ud.soy + (m.oy - ud.soy) * k;
      m.ox = ud.sox; m.oy = ud.soy;
      placed.push({x:m.x+m.ox, y:m.y+m.oy, r:m.r, selected:m.id === this.selected});
      const active = m.id === this.selected || m.id === this.hovered;
      const width = active ? 21 + Math.sin(t*2+s.userData.phase) : ud.sz;
      s.scale.setScalar(px * width);
      s.center.set(.5-m.ox/width,.5-m.oy/width);
      // Soft halo pulse, each probe on its own phase.
      const halo = s.children[0], pulse = .5 + .5 * Math.sin(t * 1.6 + s.userData.phase * 3);
      const hs = 2.4 * (1 + (this.reduceMotion ? 0 : .14 * pulse));
      halo.scale.setScalar(hs);
      halo.material.opacity = this.reduceMotion ? .32 : .2 + .2 * pulse;
      halo.center.set(.5-m.ox/(width*hs),.5-m.oy/(width*hs));
      s.userData.ox = m.ox; s.userData.oy = -m.oy;
    }
  }

  // Near a screen edge a label may slide up to 24 px back inside rather than lose that side.
  clampX(left, w) {
    const lo = this.insets.left + 6, hi = innerWidth - this.insets.right - 6 - w;
    if (left < lo && lo - left <= 24) return lo;
    if (left > hi && left - hi <= 24) return hi;
    return left;
  }

  // Only the names compete for space. Marker rendering, picking and keyboard
  // access via the list remain independent of zoom. Use the same fit as reset.
  updateNameLimit(zoom, area) {
    const em = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const overview = THREE.MathUtils.clamp(Math.round(area / (22 * em) ** 2), 2, 3);
    const target = overview * (1 + 1.5 * Math.max(0, Math.log2(zoom)));
    // A small dead band prevents oscillation at a tier boundary during a pinch.
    if (this.nameLimit == null || Math.abs(target - this.nameLimit) > .65) this.nameLimit = Math.round(target);
  }

  // Pick names and directions on a slow clock. In between, follow the projected
  // anchors and check the actual drawn rectangles on every frame.
  layoutLabels(dt = 1 / 60) {
    const camera = this.camera, W = innerWidth, H = innerHeight;
    const focal = H * camera.projectionMatrix.elements[5] / 2;
    const v = new THREE.Vector3();
    const box = (x,y,w,h) => ({left:x-w/2,top:y-h/2,right:x+w/2,bottom:y+h/2});
    const phone = W <= 820, zoom = phone ? this.overviewDistance() / this.controls.getDistance() : 1;
    const hits = (a,b,m = 0) => a.left < b.right+m && a.right > b.left-m && a.top < b.bottom+m && a.bottom > b.top-m;
    const now = performance.now();
    const key = `${this.view}|${this.selected}|${this.hovered}|${this.showLabels}|${W}x${H}`;
    const evaluate = now >= (this.labelsDue ?? 0) || key !== this.labelsKey;
    if (evaluate) { this.labelsDue = now + LABEL_EVAL_MS; this.labelsKey = key; }

    // 1) Project every label anchor (cheap; no DOM reads).
    const anchors = [];
    for (const l of this.labels) {
      const ud = l.userData;
      if (!this.isInView(l)) continue;
      const {probe:id,cluster,replaces} = ud;
      const cls = l.element.classList;
      v.setFromMatrixPosition(l.matrixWorld);
      const d = camera.position.distanceTo(v);
      v.project(camera);
      if (v.z > 1 || v.z < -1) continue;
      const x = (v.x+1)*W/2 + (l.parent.userData.ox || 0), y = (1-v.y)*H/2 + (l.parent.userData.oy || 0);
      const on = !!ud.on, slack = on ? 1.1 : 1;            // distance thresholds with hysteresis
      const priority = id && (id === this.selected || id === this.hovered);
      const group = !id && cluster;
      let gap = 10, rank = 0, ok = true, block = null;
      if (id) {
        const size = Math.max(5, (l.parent.userData.sz ?? 15) * .8);
        block = box(x,y,size,size);
        const threshold = (cluster ? (ud.view === 'earth' ? 65 : 24) : (ud.view === 'earth' ? 600 : 420)) * slack;
        // Resolve individual members earlier on a magnified phone map.
        const expanded = phone && cluster && zoom * slack > 1.3;
        if (!priority && (!this.showLabels || (!expanded && d > threshold))) ok = false;
        rank = priority ? (id === this.selected ? 1000 : 900) : cluster ? 160 : 180;
        gap = id === this.selected ? 34 : 12;
      } else if (group) {
        if (d < cluster.R*5/slack) ok = false;
        gap = Math.min(85,cluster.R*focal/d)+6;
        rank = 400;
      } else if (cls.contains('planet')) {
        const r = l.parent.userData.radius*focal/d;
        block = box(x,y,2*r,2*r);
        gap = r+7;
        rank = cls.contains('sun') ? 350 : 300;
      } else if (ud.moonOf) {
        if (!this.showLabels || camera.position.distanceTo(ud.moonOf.position) > MOON_SHOW_DIST) ok = false;
        rank = 120; gap = 9;
      } else {
        if (!this.showLabels || (W <= 820 && cls.contains('small') && d > 135*slack && this.view === 'solar')) ok = false;
        rank = cls.contains('dir') ? 250 : cls.contains('ring') ? 20 : 60;
      }
      if (x < 0 || x > W || y < 0 || y > H) ok = false;
      anchors.push({l,id,x,y,gap,rank,group,ok,block,replaces,priority});
    }

    // 2) Declutter pass (throttled). All DOM reads happen here, before any writes.
    if (evaluate) {
      const placed = [], replaced = new Set();
      this.chromeBlocks = [];
      let top = 0, bottom = H;
      for (const el of this.mapControls) {
        if (!el.offsetWidth || getComputedStyle(el).visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (phone && el.matches('.topbar')) top = r.bottom;
        else if (phone && el.matches('.mbar')) bottom = r.top;
        else this.chromeBlocks.push(r);
      }
      bottom = Math.min(bottom, H - this.insets.bottom);
      this.bounds = { left:this.insets.left + 6, right:W - this.insets.right - 6, top:top + 6, bottom:bottom - 6 };
      if (phone) this.updateNameLimit(zoom, W * (bottom - top));
      for (const a of anchors) {
        if (a.block) placed.push(a.block);
        if (a.ok && a.group && a.replaces) replaced.add(a.replaces);
        const el = a.l.element, ud = a.l.userData;
        const w = el.offsetWidth+1, h = el.offsetHeight+1;
        // Font changes and selected names need a fresh origin, not a tween
        // from the previous, narrower box that can carry the text off screen.
        if (w !== ud.w || h !== ud.h) ud.sx = undefined;
        ud.w = w; ud.h = h;
      }
      // Prefer isolated markers, keeping incumbents ahead of near ties.
      const cands = anchors.filter((a) => a.ok && !replaced.has(a.l));
      for (const a of cands) {
        if (a.l.userData.on) a.rank += 14;
        if (phone && a.id && !a.priority) {
          let space = 96;
          for (const b of anchors) if (b !== a && b.block) space = Math.min(space, Math.hypot(a.x-b.x, a.y-b.y));
          a.rank += space / 4;
        }
      }
      cands.sort((a,b) => b.rank - a.rank);
      const decided = new Set();
      let names = 0;
      for (const a of cands) {
        if (phone && a.id && !a.priority && names >= this.nameLimit) continue;
        const ud = a.l.userData, w = ud.w, h = ud.h, dx = w/2+a.gap, dy = h/2+a.gap;
        const side = a.x < W/2+this.shift ? -1 : 1, up = a.y < H/2 ? -1 : 1;
        const selectedPhone = phone && a.id && a.id === this.selected;
        const dirs = selectedPhone ? [[0,-1],[0,1],[side,0],[-side,0]]
          : a.group ? [[0,up],[side,0],[0,-up],[-side,0]]
          : a.id ? [[side,0],[0,up],[0,-up],[-side,0]]
          : [[0,1],[0,-1],[side,0],[-side,0]];
        dirs.push([side,up],[-side,up],[side,-up],[-side,-up]);   // diagonals: step aside rather than hide
        // A selected lander can be projected inside a large disc. Look for
        // space above or below it, returning to the marker as soon as possible.
        if (a.priority) {
          for (let y = dy + h; y < H / 3; y += h) dirs.push([0, up*y/dy], [0, -up*y/dy]);
        }
        if (!selectedPhone && ud.dir && Math.abs(ud.dir[1]) <= 1) dirs.unshift(ud.dir);
        // In a crowded cluster prefer a name near the ring to losing it behind a disc.
        if (selectedPhone) dirs.push(...dirs.slice(0,4));
        let attempt = 0;
        for (const dir of dirs) {
          const fallback = selectedPhone && ++attempt > dirs.length - 4;
          const r = box(this.clampX(a.x+dir[0]*dx-w/2, w)+w/2, a.y+dir[1]*dy, w, h);
          const margin = ud.on && dir === ud.dir ? 1 : 5;
          if (!this.labelFits(r) || (!fallback && placed.some((q) => hits(r,q,margin)))) continue;
          if (!ud.on || dir[0] !== ud.dir?.[0] || dir[1] !== ud.dir?.[1]) ud.sx = undefined;
          ud.dir = dir;
          placed.push(r);
          decided.add(a.l);
          if (a.id) names++;
          break;
        }
      }
      for (const l of this.labels) {
        const ud = l.userData, on = decided.has(l);
        if (!on) ud.dir = undefined;
        if (on !== !!ud.on) { ud.on = on; l.element.classList.toggle('hidden', !on); }
      }
      this.labelOrder = [...decided];
    }

    // 3) Per-frame follow for shown labels: eased, whole-pixel, with a dead band.
    const rects = new Map(), k = 1 - Math.exp(-dt * 22);
    const projected = new Map(anchors.map((a) => [a.l, a])), drawn = [];
    for (const l of this.labelOrder) {
      const a = projected.get(l), ud = l.userData;
      if (!ud.on) continue;
      if (!a || !a.ok) { this.hideLabel(l); continue; }
      const w = ud.w, h = ud.h;
      const tx = this.clampX(a.x + ud.dir[0]*(w/2+a.gap) - w/2, w), ty = a.y + ud.dir[1]*(h/2+a.gap) - h/2;
      if (ud.sx === undefined || Math.hypot(tx-ud.sx, ty-ud.sy) > 120) { ud.sx = tx; ud.sy = ty; }
      else { ud.sx += (tx-ud.sx)*k; ud.sy += (ty-ud.sy)*k; }
      let px = ud.px ?? Math.round(ud.sx), py = ud.py ?? Math.round(ud.sy);
      if (Math.abs(ud.sx-px) >= .75) px = Math.round(ud.sx);
      if (Math.abs(ud.sy-py) >= .75) py = Math.round(ud.sy);
      // No off-screen grace period, even during fast zoom/rotation. Never slide
      // through a neighbouring name when switching sides.
      const r = {left:px, top:py, right:px+w, bottom:py+h};
      if (!this.labelFits(r) || drawn.some((q) => hits(r,q))) { this.hideLabel(l); continue; }
      drawn.push(r);
      if (px !== ud.px || py !== ud.py) { ud.px = px; ud.py = py; l.element.style.transform = `translate3d(${px}px,${py}px,0)`; }
      if (a.id) rects.set(a.id, r);
      else if (ud.body) rects.set('body:' + ud.body, r);
    }
    this.labelRects = rects;
  }

  labelFits(r) {
    const b = this.bounds;
    return r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom &&
      !this.chromeBlocks.some((q) => r.left < q.right+4 && r.right > q.left-4 && r.top < q.bottom+4 && r.bottom > q.top-4);
  }

  hideLabel(l) {
    l.userData.on = false;
    l.element.classList.add('hidden');
  }
}
