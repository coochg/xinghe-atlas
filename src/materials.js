// Locally bundled Solar System Scope maps, CC BY 4.0. See the map guide.
import * as THREE from 'three';

const maps = new Map();
const loader = new THREE.TextureLoader();
function texture(name) {
  if (!maps.has(name)) maps.set(name, loader.load(`./textures/${name}.jpg`));
  return maps.get(name);
}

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
  const map = { venus:'venus_atmosphere', earth:'earth_daymap', pluto:'moon' }[name] || name;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      surface: { value:texture(map) },
      clouds: { value:name === 'earth' ? texture('earth_clouds') : null },
      lightDir: { value:sunDir },
      rim: { value:new THREE.Color(tint).convertLinearToSRGB() },
    },
    defines: { [name.toUpperCase()]:1 },
    vertexShader,
    fragmentShader:`
      varying vec2 texUV;
      varying vec3 n;
      varying vec3 eye;
      uniform sampler2D surface;
      uniform sampler2D clouds;
      uniform vec3 lightDir;
      uniform vec3 rim;
      void main() {
        vec3 N = normalize(n);
        float edge = 1.-max(dot(N,normalize(eye)),0.);
        vec3 c = texture2D(surface,texUV).rgb;
        #ifdef SUN
          vec3 heat = vec3(1.,.27,.045) + vec3(.16,.84,.75)*smoothstep(.19,.92,c.g);
          gl_FragColor = vec4(heat + vec3(.08,.26,.34)*pow(edge,2.),1.);
        #else
          vec3 L = mat3(viewMatrix)*normalize(lightDir);
          float phase = dot(N,L);
          float illumination = .29 + .84 * smoothstep(-.25,.89,phase);
          #ifdef EARTH
            c = mix(c*vec3(1.05,1.36,1.65), vec3(1.),texture2D(clouds,texUV).r*.95);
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
    uniforms: { galaxy:{ value:texture('stars_milky_way') } },
    side:THREE.BackSide, depthWrite:false, vertexShader,
    fragmentShader:`
      varying vec2 texUV;
      uniform sampler2D galaxy;
      void main() {
        vec3 photo = texture2D(galaxy,texUV).rgb;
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
  for (const [count,size] of [[30000,1.8],[4300,2.7],[380,5.4]]) {
    const positions = [], colors = [];
    for (let i=0;i<count;i++) {
      const a = 2*Math.PI*random(), y = 2*random()-1, r = Math.sqrt(1-y*y);
      positions.push(7000*r*Math.sin(a),7000*y,7000*r*Math.cos(a));
      const b = .15 + .85*random()**2;
      colors.push(b*(.52+random()*.47), b*.83, b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    group.add(new THREE.Points(geo,new THREE.PointsMaterial({size, map:dot, vertexColors:true,
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, sizeAttenuation:false})));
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
