// Locally bundled Solar System Scope maps (CC BY 4.0), shipped as WebP. See the map guide.
// The first frame uses the shaders' procedural surfaces. Load each map once afterwards.
import * as THREE from 'three';

const TEXTURES = ['sun', 'earth_daymap', 'earth_clouds', 'mercury', 'venus_atmosphere', 'mars', 'jupiter',
  'saturn', 'uranus', 'neptune', 'moon', 'stars_milky_way'];
const progress = { loaded: 0, total: TEXTURES.length, failed: 0 };
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn({ ...progress }));
/** Subscribe to texture load progress ({loaded,total,failed}); called immediately with the current state. */
export function onTextureProgress(fn) { listeners.add(fn); fn({ ...progress }); return () => listeners.delete(fn); }
let markReady;
/** Resolves once every map has loaded or failed (never rejects). */
export const texturesReady = new Promise((r) => { markReady = r; });

const maps = new Map(TEXTURES.map(name => [name, { surface: { value: null }, fade: { value: 0 } }]));
const fading = new Set();
// Phones get half-size maps (public/textures/sm/, built by scripts/webp.mjs): about a third of the bytes.
const SMALL = matchMedia('(max-width: 820px)').matches || navigator.connection?.saveData === true;
export const textureUrl = (name, small = SMALL) => __ATLAS_TEXTURES__[(small ? 'sm/' : '') + name + '.webp'];
const surfaceMap = name => ({ venus:'venus_atmosphere', earth:'earth_daymap', pluto:'moon' }[name] || name);

// The first projection is available after scene.start(). Rank only once, not on every frame.
function textureOrder(scene) {
  const objects = scene.view === 'earth' ? { earth:scene.emEarth, moon:scene.emMoon }
    : { sun:scene.sun, ...scene.planetMeshes };
  const visible = [];
  for (const [name, mesh] of Object.entries(objects)) {
    const v = mesh.getWorldPosition(new THREE.Vector3());
    const size = mesh.userData.radius / Math.max(.01, v.distanceTo(scene.camera.position));
    v.project(scene.camera);
    if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) <= 1)
      visible.push({ key:surfaceMap(name), size });
  }
  const order = visible.sort((a,b) => b.size-a.size).map(v => v.key);
  order.splice(2, 0, 'stars_milky_way');
  if (order.includes('earth_daymap')) order.push('earth_clouds');
  return order;
}
// 与原来的 TextureLoader 一样使用 Image，显式取消超时的请求，并且只补失败项。
export function startTextures(scene) {
  const visible = textureOrder(scene);
  for (const name of new Set([...visible, ...TEXTURES])) {
    const entry = maps.get(name);
    if (entry.surface.value || entry.pending) continue;
    if (entry.failed) { progress.failed--; progress.loaded--; }
    entry.pending = true;
    entry.failed = false;
    const image = new Image();
    // Also order src assignment for browsers that don't implement fetchPriority.
    image.fetchPriority = !visible.includes(name) ? 'low' : visible.indexOf(name) < 3 ? 'high' : 'auto';
    const finish = error => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      entry.pending = false;
      if (error) {
        image.removeAttribute('src');
        console.warn('贴图未能载入', name, error);
        entry.failed = true;
        progress.failed++;
      } else {
        const texture = new THREE.Texture(image);
        texture.needsUpdate = true;
        entry.surface.value = texture;
        entry.start = performance.now();
        fading.add(entry);
      }
      progress.loaded++;
      emit();
      if (progress.loaded === progress.total) markReady();
    };
    const timer = setTimeout(() => finish('请求超时'), 60000);
    image.onload = () => finish();
    image.onerror = () => finish('请求或解码失败');
    image.src = textureUrl(name);
  }
  emit();
}

/** Advance texture fade-ins; call once per frame. `instant` skips the fade (reduced motion). */
export function tickTextureFades(instant = false) {
  const now = performance.now();
  for (const e of fading) {
    e.fade.value = instant ? 1 : Math.min(1, (now - e.start) / 220);
    if (e.fade.value >= 1) fading.delete(e);
  }
}

// Flat base colours (display space) shown before a map arrives, roughly each map's mean.
const BASE = {
  sun: 0xf2a33c, mercury: 0x8c8178, venus: 0xd8b878, earth: 0x2f6fb4, mars: 0xb4583a, jupiter: 0xc6a684,
  saturn: 0xd6bd8a, uranus: 0x9fd8de, neptune: 0x4b6fd8, moon: 0x969391, pluto: 0xa89884,
};
const base = (name) => new THREE.Color(BASE[name] ?? 0x8899aa).convertLinearToSRGB();

// Map colours are sampled and shaded in display space for legibility at atlas scale.
const vertexShader = `
  varying vec2 texUV;
  varying vec3 n;
  varying vec3 eye;
  void main() {
    texUV = uv;
    n = normalMatrix * normal;
    vec4 p = modelViewMatrix * vec4(position,1.);
    eye = -p.xyz;
    gl_Position = projectionMatrix * p;
  }`;

export function globe(name, radius, sunDir, tint) {
  const map = surfaceMap(name);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      surface: maps.get(map).surface,
      surfaceFade: maps.get(map).fade,
      clouds: name === 'earth' ? maps.get('earth_clouds').surface : { value:null },
      cloudFade: name === 'earth' ? maps.get('earth_clouds').fade : { value:0 },
      base: { value:base(name) },
      lightDir: { value:sunDir },
      rim: { value:new THREE.Color(tint).convertLinearToSRGB() },
    },
    defines: name === 'sun' || name === 'earth' ? { [name.toUpperCase()]:1 } : {},
    vertexShader,
    fragmentShader:`
      varying vec2 texUV;
      varying vec3 n;
      varying vec3 eye;
      uniform sampler2D surface;
      uniform sampler2D clouds;
      uniform float surfaceFade;
      uniform float cloudFade;
      uniform vec3 base;
      uniform vec3 lightDir;
      uniform vec3 rim;
      void main() {
        vec3 N = normalize(n);
        float edge = 1.-max(dot(N,normalize(eye)),0.);
        // Procedural stand-in until the map has loaded: base colour with soft latitude bands.
        float lat = texUV.y;
        vec3 proc = base * (.86 + .1*sin(lat*37.+sin(texUV.x*12.)*.6) + .06*sin(lat*91.));
        #ifdef SUN
          proc = base * (.97 + .03*sin(texUV.x*40.+lat*25.));  // the heat ramp below amplifies bands
        #endif
        vec3 c = surfaceFade > 0. ? mix(proc, texture2D(surface,texUV).rgb, surfaceFade) : proc;
        #ifdef SUN
          vec3 heat = vec3(1.,.27,.045) + vec3(.16,.84,.75)*smoothstep(.19,.92,c.g);
          gl_FragColor = vec4(heat + vec3(.08,.26,.34)*pow(edge,2.),1.);
        #else
          vec3 L = mat3(viewMatrix)*normalize(lightDir);
          float phase = dot(N,L);
          float illumination = .29 + .84 * smoothstep(-.25,.89,phase);
          #ifdef EARTH
            c = mix(c*vec3(1.05,1.36,1.65), vec3(1.),cloudFade > 0. ? texture2D(clouds,texUV).r*.95*cloudFade : 0.);
            c += vec3(.04,.22,.52)*pow(edge,1.5);
          #endif
          vec3 atmosphere = rim * (.24 + .53*max(phase,0.)) * pow(edge, 2.);
          gl_FragColor = vec4(c * illumination + atmosphere + vec3(.015,.023,.05),1.);
        #endif
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius,64,48),material);
  mesh.userData.radius = radius;
  return mesh;
}

export function skyDome() {
  const material = new THREE.ShaderMaterial({
    uniforms: { galaxy:maps.get('stars_milky_way').surface, galaxyFade:maps.get('stars_milky_way').fade },
    side:THREE.BackSide, depthWrite:false, vertexShader,
    fragmentShader:`
      varying vec2 texUV;
      uniform sampler2D galaxy;
      uniform float galaxyFade;
      void main() {
        vec3 photo = galaxyFade > 0. ? texture2D(galaxy,texUV).rgb*galaxyFade : vec3(0.);
        float band = exp(-125.*pow(abs(texUV.y-.5),2.));
        vec3 base = vec3(.014,.029,.064) + band*vec3(.008,.019,.04);
        gl_FragColor = vec4(base + photo*vec3(.4,.55,.8),1.);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(9500,96,64), material);
  const axis = new THREE.Vector3(-.52,.65,-.55).normalize();
  const center = new THREE.Vector3(-.28,-.76,-.59);
  const z = center.clone().cross(axis).normalize();
  sky.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis.clone().cross(z),axis,z));
  sky.renderOrder = -10;
  return sky;
}

export function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function stars() {
  // Seed the sky so the star pattern is stable across visits.
  let seed = 137;
  const random = () => (seed = seed * 16807 % 2147483647)/2147483647;
  const group = new THREE.Group();
  const dot = canvasTex(64, g => {
    const gradient = g.createRadialGradient(32,32,0,32,32,32);
    gradient.addColorStop(0,'white');
    gradient.addColorStop(.32,'#ffffffb0');
    gradient.addColorStop(1,'#ffffff00');
    g.fillStyle = gradient; g.fillRect(0,0,64,64);
  });
  const time = { value:0 };
  group.userData.time = time;
  let tseed = 7919;  // separate stream so the star layout itself is unchanged
  const trand = () => (tseed = tseed * 16807 % 2147483647)/2147483647;
  for (const [count,size] of [[30000,1.8],[4300,2.7],[380,5.4]]) {
    const positions = [], colors = [], twinkle = [];
    for (let i=0;i<count;i++) {
      // phase, depth: about a third of stars twinkle noticeably, the rest barely shimmer.
      twinkle.push(trand()*6.2832, trand() < .34 ? .3 + trand()*.4 : trand()*.12);
      const a = 2*Math.PI*random(), y = 2*random()-1, r = Math.sqrt(1-y*y);
      positions.push(7000*r*Math.sin(a),7000*y,7000*r*Math.cos(a));
      const b = .15 + .85*random()**2;
      colors.push(b*(.52+random()*.47), b*.83, b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.setAttribute('twinkle',new THREE.Float32BufferAttribute(twinkle,2));
    const material = new THREE.PointsMaterial({size, map:dot, vertexColors:true,
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, sizeAttenuation:false});
    // Twinkle in the vertex shader: one sine per star, no per-frame CPU work.
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = time;
      shader.vertexShader = 'attribute vec2 twinkle;\nuniform float time;\n' + shader.vertexShader.replace('#include <color_vertex>',
        '#include <color_vertex>\n  vColor.rgb *= 1. - twinkle.y * (.5 + .5 * sin(time * (.6 + fract(twinkle.x) * 1.4) + twinkle.x));');
    };
    group.add(new THREE.Points(geo, material));
  }
  return group;
}

// Soft falloff outside the Sun's limb. The opaque sphere masks the core.
export function corona() {
  const map = canvasTex(1024,(g,s) => {
    const gr = g.createRadialGradient(s/2,s/2,0,s/2,s/2,s/2);
    for (const [r,c] of [[0,'#fffbdc'],[.103,'#ffda8e'],[.116,'#ff922cba'],[.15,'#ff78166a'],
      [.23,'#ff751432'],[.42,'#ff690c13'],[1,'#ff780000']]) gr.addColorStop(r,c);
    g.fillStyle = gr; g.fillRect(0,0,s,s);
    g.translate(s/2,s/2);
    for(let i=0;i<1700;i++) {
      g.rotate(2.399963);
      const length = 58 + (1+Math.sin(i*.2))*9 + 39*Math.sin(i*3.1)**8;
      g.strokeStyle='#ffbb5606';
      g.beginPath(); g.moveTo(52,0); g.quadraticCurveTo(67,3,length,7); g.stroke();
    }
  });
  return new THREE.Sprite(new THREE.SpriteMaterial({map, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false}));
}

// Schematic main belt. A sparse, inclined band of dust adds a depth cue when
// rotating the chart. These points are decorative, never selectable targets.
export function belt(scale) {
  let seed = 59;
  const random = () => (seed = seed * 16807 % 2147483647)/2147483647;
  const positions = [], colors = [];
  for (let i=0;i<12500;i++) {
    const a = random()*Math.PI*2;
    const au = 2.67 + (random()+random()-1)*.69;
    if (Math.abs(au-2.5)<.025 || Math.abs(au-2.82)<.02) continue;
    const r = scale * Math.sqrt(au);
    const y = (random()+random()-1)*r*.085;
    positions.push(Math.cos(a)*r, y, Math.sin(a)*r);
    const b = .046+random()**6*.78;
    colors.push(b*.73,b*.84,b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return new THREE.Points(geo,new THREE.PointsMaterial({size:1.1,vertexColors:true,transparent:true,
    depthWrite:false,blending:THREE.AdditiveBlending,opacity:.42,sizeAttenuation:false}));
}
