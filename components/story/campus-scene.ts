import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { chapters, FINALE } from './story-data';
import {
  checkTexture,
  damp,
  disposeTree,
  easeInOut,
  formTexture,
  glowTexture,
  passTexture,
  seeded,
  smooth,
  softPointsMaterial,
} from './textures';

export interface CampusScene {
  setChapter(index: number): void;
  setPaused(paused: boolean): void;
  dispose(): void;
}

const P = {
  skyTop: '#dccff8',
  skyMid: '#fbe2ee',
  skyLow: '#fff2d6',
  fog: '#f8e8f1',
  ground: '#f6effa',
  lawn: '#e2f2e8',
  path: '#fff6e0',
  lavender: '#cdbcf3',
  lavenderDeep: '#a48ade',
  pink: '#f8cadd',
  pinkDeep: '#ef9fc0',
  butter: '#fbe6a5',
  butterDeep: '#f3cd6c',
  mint: '#bfe8d5',
  mintDeep: '#7fcfac',
  cream: '#fffaf1',
  peach: '#fdd8c3',
};

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// Campus geography. The flow runs hostel → faculty → warden → clock tower → gate → home.
const HOSTEL = v(-9, 0, 3.5);
const FACULTY = v(-3.5, 0, -7);
const WARDEN = v(5.5, 0, -5);
const TOWER = v(0, 0, 0);
const OUT_DIR = v(0.832, 0, 0.555).normalize();
const GATE = OUT_DIR.clone().multiplyScalar(15.5);
const HOME = OUT_DIR.clone().multiplyScalar(25);
const CENTRE_AIR = v(0, 7.6, 0);
const SIDE = v(-OUT_DIR.z, 0, OUT_DIR.x);
const at = (base: THREE.Vector3, dir: number, y: number) =>
  base.clone().addScaledVector(OUT_DIR, dir).setY(y);

const routes = {
  rise: [v(-9, 2.7, 5.1), v(-9, 5.7, 4.7)],
  approvals: new THREE.CatmullRomCurve3([
    v(-9, 5.7, 4.7),
    v(-7.6, 6.7, -1.4),
    v(-3.5, 6.3, -7),
    v(1.2, 6.9, -7.3),
    v(5.5, 5.4, -5),
  ]),
  exit: new THREE.CatmullRomCurve3([
    CENTRE_AIR.clone(),
    v(5.6, 4.6, 4.3),
    at(GATE, -2.6, 2.3),
    at(GATE, 0, 2.2),
    at(GATE, 3.2, 2.1),
    at(HOME, -2, 2),
  ]),
  back: new THREE.CatmullRomCurve3([
    at(HOME, -2, 2),
    at(GATE, 3.2, 2.1),
    at(GATE, 0, 2.2),
    at(GATE, -2.6, 2.3),
    v(4, 5, 3.4),
    CENTRE_AIR.clone(),
  ]),
};

/** Maps chapter time to curve progress through eased segments, so the pass can pause at stations. */
function profile(t: number, stops: [number, number][]) {
  for (let i = 1; i < stops.length; i++) {
    const [t1, u1] = stops[i];
    const [t0, u0] = stops[i - 1];
    if (t <= t1) return u0 + (u1 - u0) * easeInOut((t - t0) / Math.max(1e-6, t1 - t0));
  }
  return stops[stops.length - 1][1];
}

function standard(color: string, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...extra });
}

export function createCampusScene(container: HTMLElement): CampusScene {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.className = 'story-canvas';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(P.fog, 48, 120);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
  camera.position.set(0, 30, 48);

  // Sky dome with a three-stop pastel gradient.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(200, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(P.skyTop) },
        mid: { value: new THREE.Color(P.skyMid) },
        low: { value: new THREE.Color(P.skyLow) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() {
          vPos = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 mid; uniform vec3 low;
        varying vec3 vPos;
        void main() {
          float h = vPos.y;
          vec3 c = h > 0.05 ? mix(mid, top, smoothstep(0.05, 0.6, h)) : mix(low, mid, smoothstep(-0.25, 0.05, h));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }
      `,
    })
  );
  scene.add(sky);

  // Light: soft sky fill plus a warm sun that drifts across the story.
  const hemi = new THREE.HemisphereLight('#f6efff', '#ffe9dc', 1.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff1dd', 2.1);
  sun.position.set(-18, 26, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 6;
  scene.add(sun);

  const world = new THREE.Group();
  scene.add(world);
  const add = <T extends THREE.Object3D>(obj: T, parent: THREE.Object3D = world) => {
    parent.add(obj);
    return obj;
  };
  const shade = <T extends THREE.Mesh>(m: T, cast = true) => {
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  };

  // Ground, campus lawn and the home island beyond the gate.
  const ground = add(new THREE.Mesh(new THREE.CircleGeometry(160, 64), standard(P.ground)));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  const lawn = add(
    shade(new THREE.Mesh(new THREE.CylinderGeometry(17, 17.8, 0.6, 72), standard(P.lawn)), false)
  );
  lawn.position.y = 0.3;
  const homeLawn = add(
    shade(new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5, 0.4, 48), standard(P.lawn)), false)
  );
  homeLawn.position.copy(HOME).setY(0.2);

  // Paths as flat ribbons.
  const ribbon = (points: THREE.Vector3[], width: number, y: number, color: string) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const samples = curve.getSpacedPoints(80);
    const pos: number[] = [];
    const idx: number[] = [];
    samples.forEach((p, i) => {
      const next = samples[Math.min(i + 1, samples.length - 1)];
      const prev = samples[Math.max(i - 1, 0)];
      const dir = next.clone().sub(prev).setY(0).normalize();
      const side = v(-dir.z, 0, dir.x).multiplyScalar(width / 2);
      pos.push(p.x + side.x, y, p.z + side.z, p.x - side.x, y, p.z - side.z);
      if (i < samples.length - 1) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = add(new THREE.Mesh(g, standard(color, { side: THREE.DoubleSide })));
    m.receiveShadow = true;
    return m;
  };
  ribbon([v(-9, 0, 5.4), v(-5, 0, 3.4), v(-1.4, 0, 1)], 1.1, 0.62, P.path);
  ribbon([v(-3.5, 0, -5.4), v(-2, 0, -3), v(-0.6, 0, -1.2)], 1.1, 0.62, P.path);
  ribbon([v(5, 0, -3.6), v(2.6, 0, -1.8), v(0.9, 0, -0.6)], 1.1, 0.62, P.path);
  ribbon([v(1.2, 0, 0.8), at(GATE, -6, 0), at(GATE, 0, 0), at(GATE, 4.5, 0)], 1.4, 0.625, P.path);
  ribbon([at(GATE, 4.5, 0), at(HOME, -5, 0), at(HOME, -2.4, 0)], 1.2, 0.16, P.path);
  const plaza = add(new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), standard(P.path)));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.63;
  plaza.receiveShadow = true;

  // Windows are shared across every building as one instanced mesh.
  const windowSpots: THREE.Matrix4[] = [];
  const windowAt = (x: number, y: number, z: number, ry = 0) =>
    windowSpots.push(
      new THREE.Matrix4().compose(
        v(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
        v(1, 1, 1)
      )
    );

  const block = (
    base: THREE.Vector3,
    w: number,
    h: number,
    d: number,
    color: string,
    roof: string,
    rows: number,
    cols: number
  ) => {
    const g = add(new THREE.Group());
    g.position.copy(base);
    const body = add(
      shade(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, 0.2), standard(color))),
      g
    );
    body.position.y = 0.6 + h / 2;
    const cap = add(
      shade(
        new THREE.Mesh(new RoundedBoxGeometry(w + 0.35, 0.28, d + 0.35, 3, 0.12), standard(roof))
      ),
      g
    );
    cap.position.y = 0.6 + h + 0.1;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++)
        windowAt(
          base.x - w / 2 + (w / (cols + 1)) * (c + 1),
          0.6 + (h / (rows + 1)) * (r + 1) + 0.15,
          base.z + d / 2 + 0.02
        );
    return g;
  };

  // Hostel: tall and pink, where every story begins.
  block(HOSTEL, 3.4, 3.6, 2.6, P.pink, '#fbe0ea', 3, 3);
  // Academic block with a pediment and columns: the faculty.
  const faculty = block(FACULTY, 5, 3, 2.6, P.lavender, '#e6dcfb', 2, 4);
  // A triangular prism: a 3-sided cylinder laid along the building depth, apex up.
  const prism = new THREE.CylinderGeometry(1.45, 1.45, 2.8, 3);
  prism.rotateX(-Math.PI / 2);
  const pediment = add(shade(new THREE.Mesh(prism, standard('#e6dcfb'))), faculty);
  pediment.scale.set(1.9, 0.5, 1);
  pediment.position.set(0, 4.2, 0);
  for (let i = 0; i < 4; i++) {
    const col = add(
      shade(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.8, 14), standard(P.cream))),
      faculty
    );
    col.position.set(-1.8 + i * 1.2, 2.0, 1.55);
  }
  // Warden office: butter yellow with a pyramid roof.
  const warden = block(WARDEN, 3, 2.4, 2.4, P.butter, '#fdf0c9', 2, 2);
  const pyramid = add(
    shade(new THREE.Mesh(new THREE.ConeGeometry(2.45, 1.3, 4), standard(P.peach))),
    warden
  );
  pyramid.position.y = 4.0;
  pyramid.rotation.y = Math.PI / 4;
  // Clock tower at the heart of campus.
  const tower = add(new THREE.Group());
  tower.position.copy(TOWER);
  add(
    shade(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 4.2, 28), standard(P.cream))),
    tower
  ).position.y = 2.7;
  add(
    shade(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.3, 28), standard(P.lavender))),
    tower
  ).position.y = 4.9;
  const dome = add(
    shade(
      new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2),
        standard(P.lavenderDeep)
      )
    ),
    tower
  );
  dome.position.y = 5.05;
  const face = add(
    new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 32),
      standard(P.butter, { emissive: P.butter, emissiveIntensity: 0.35 })
    ),
    tower
  );
  face.position.set(0, 3.9, 1.0);
  // Home, just beyond the gate.
  const home = block(
    HOME.clone().addScaledVector(OUT_DIR, 0.6),
    2.2,
    1.5,
    2,
    P.peach,
    '#fde9dc',
    1,
    2
  );
  const homeRoof = add(
    shade(new THREE.Mesh(new THREE.ConeGeometry(1.95, 1.1, 4), standard(P.pinkDeep))),
    home
  );
  homeRoof.position.y = 2.95;
  homeRoof.rotation.y = Math.PI / 4;

  const windows = new THREE.InstancedMesh(
    new RoundedBoxGeometry(0.34, 0.42, 0.06, 2, 0.05),
    standard('#fff8e8', { emissive: '#ffe3a3', emissiveIntensity: 0.45 }),
    windowSpots.length
  );
  windowSpots.forEach((m, i) => windows.setMatrixAt(i, m));
  add(windows);

  // The gate: two pillars and an arch, facing the road out.
  const gate = add(new THREE.Group());
  gate.position.copy(GATE).setY(0.6);
  gate.rotation.y = Math.atan2(OUT_DIR.x, OUT_DIR.z);
  const gateMat = standard(P.mint, { emissive: P.mintDeep, emissiveIntensity: 0 });
  for (const side of [-1, 1]) {
    const pillar = add(
      shade(new THREE.Mesh(new RoundedBoxGeometry(0.7, 3.2, 0.7, 3, 0.14), gateMat)),
      gate
    );
    pillar.position.set(side * 1.75, 1.6, 0);
    const lamp = add(
      new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 16, 12),
        standard(P.butter, { emissive: P.butterDeep, emissiveIntensity: 0.6 })
      ),
      gate
    );
    lamp.position.set(side * 1.75, 3.45, 0);
  }
  const arch = add(
    shade(new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.2, 14, 40, Math.PI), gateMat)),
    gate
  );
  arch.position.y = 3.2;
  const scanLine = add(
    new THREE.Mesh(
      new THREE.PlaneGeometry(3.0, 0.09),
      new THREE.MeshBasicMaterial({
        color: '#8fe3bf',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    ),
    gate
  );
  const gateLight = add(new THREE.PointLight('#9be8c6', 0, 9, 1.6), gate);
  gateLight.position.set(0, 2.2, 0.6);

  // Fence posts around the campus, open at the gate.
  const gateAngle = Math.atan2(OUT_DIR.z, OUT_DIR.x);
  const fenceSpots: number[] = [];
  for (let i = 0; i < 150; i++) {
    const a = (i / 150) * Math.PI * 2;
    const diff = Math.atan2(Math.sin(a - gateAngle), Math.cos(a - gateAngle));
    if (Math.abs(diff) > 0.13) fenceSpots.push(a);
  }
  const fence = new THREE.InstancedMesh(
    new RoundedBoxGeometry(0.16, 0.7, 0.16, 2, 0.05),
    standard('#f3e9fb'),
    fenceSpots.length
  );
  fenceSpots.forEach((a, i) =>
    fence.setMatrixAt(
      i,
      new THREE.Matrix4().makeTranslation(Math.cos(a) * 16.8, 0.95, Math.sin(a) * 16.8)
    )
  );
  fence.castShadow = true;
  add(fence);

  // Trees: deterministic scatter, kept clear of buildings and paths.
  const rand = seeded(42);
  const avoid = [HOSTEL, FACULTY, WARDEN, TOWER];
  const trees: THREE.Vector3[] = [];
  while (trees.length < 46) {
    const a = rand() * Math.PI * 2;
    const r = 3 + rand() * 12.6;
    const p = v(Math.cos(a) * r, 0, Math.sin(a) * r);
    const nearBuilding = avoid.some((b) => b.distanceTo(p) < 3.6);
    const toGate = p.clone().projectOnVector(OUT_DIR);
    const nearRoad = toGate.dot(OUT_DIR) > 0 && p.distanceTo(toGate) < 1.8;
    if (!nearBuilding && !nearRoad) trees.push(p);
  }
  // A few trees around home, leaving the side facing the road open.
  const roadAngle = Math.atan2(-OUT_DIR.z, -OUT_DIR.x);
  for (let i = 0; i < 7; i++) {
    const a = roadAngle + 0.9 + (i / 6) * (Math.PI * 2 - 1.8);
    trees.push(
      HOME.clone()
        .add(v(Math.cos(a) * 3.6, 0, Math.sin(a) * 3.6))
        .setY(-0.2)
    );
  }
  const crownColors = ['#cdebd9', '#bfe3cf', '#f9d3e3', '#fbe9b9', '#dfd3f7'].map(
    (c) => new THREE.Color(c)
  );
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.09, 0.13, 0.9, 8),
    standard('#e9cdb8'),
    trees.length
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.75, 1),
    standard('#ffffff', { flatShading: true }),
    trees.length
  );
  trees.forEach((p, i) => {
    const s = 0.75 + rand() * 0.6;
    trunks.setMatrixAt(
      i,
      new THREE.Matrix4().compose(v(p.x, p.y + 1.05, p.z), new THREE.Quaternion(), v(1, s, 1))
    );
    crowns.setMatrixAt(
      i,
      new THREE.Matrix4().compose(
        v(p.x, p.y + 1.35 + s * 0.75, p.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(), rand() * 3, 0)),
        v(s, s * 1.05, s)
      )
    );
    crowns.setColorAt(i, crownColors[Math.floor(rand() * crownColors.length)]);
  });
  trunks.castShadow = crowns.castShadow = true;
  add(trunks);
  add(crowns);

  // Clouds drifting high above.
  const clouds = add(new THREE.Group());
  const cloudMat = standard('#ffffff', { roughness: 1, transparent: true, opacity: 0.94 });
  for (let i = 0; i < 9; i++) {
    const c = add(new THREE.Group(), clouds);
    const puffs = 3 + Math.floor(rand() * 3);
    for (let j = 0; j < puffs; j++) {
      const puff = add(new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), cloudMat), c);
      puff.position.set(j * 1.25 - puffs * 0.6, rand() * 0.5, rand() * 0.8);
      puff.scale.setScalar(0.9 + rand() * 0.9);
    }
    // Kept on the horizon, well clear of every camera path.
    const a = rand() * Math.PI * 2;
    const r = 48 + rand() * 24;
    c.position.set(Math.cos(a) * r, 9 + rand() * 9, Math.sin(a) * r);
    c.scale.setScalar(1.6 + rand());
    c.userData.speed = 0.15 + rand() * 0.25;
  }

  // Floating sparkles across the whole sky.
  const sparkleCount = 420;
  const sparklePos = new Float32Array(sparkleCount * 3);
  const sparkleBase = new Float32Array(sparkleCount * 3);
  const sparkleColor = new Float32Array(sparkleCount * 3);
  const sparkleSize = new Float32Array(sparkleCount);
  const sparkleAlpha = new Float32Array(sparkleCount);
  const sparklePalette = ['#c8b5f5', '#f6b7d0', '#f8dc8a', '#9fdcbf', '#ffffff'].map(
    (c) => new THREE.Color(c)
  );
  for (let i = 0; i < sparkleCount; i++) {
    sparkleBase.set([(rand() - 0.5) * 70, 1 + rand() * 18, (rand() - 0.5) * 70], i * 3);
    const c = sparklePalette[i % sparklePalette.length];
    sparkleColor.set([c.r, c.g, c.b], i * 3);
    sparkleSize[i] = 0.25 + rand() * 0.45;
    sparkleAlpha[i] = 0.45 + rand() * 0.5;
  }
  sparklePos.set(sparkleBase);
  const sparkleGeo = new THREE.BufferGeometry();
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sparklePos, 3));
  sparkleGeo.setAttribute('color', new THREE.BufferAttribute(sparkleColor, 3));
  sparkleGeo.setAttribute('aSize', new THREE.BufferAttribute(sparkleSize, 1));
  sparkleGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sparkleAlpha, 1));
  const pointsMat = softPointsMaterial(pixelRatio);
  const sparkles = add(new THREE.Points(sparkleGeo, pointsMat), scene);
  sparkles.frustumCulled = false;

  // The hero object: a card that starts as a request and becomes a pass.
  const pass = add(new THREE.Group(), scene);
  const cardBody = add(
    new THREE.Mesh(
      new RoundedBoxGeometry(1.15, 1.56, 0.08, 4, 0.08),
      new THREE.MeshStandardMaterial({
        color: '#fffaff',
        roughness: 0.35,
        emissive: '#e9ddff',
        emissiveIntensity: 0.25,
      })
    ),
    pass
  );
  cardBody.castShadow = true;
  const faceGeo = new THREE.PlaneGeometry(1.05, 1.45);
  const formMat = new THREE.MeshBasicMaterial({
    map: formTexture(),
    transparent: true,
    toneMapped: false,
  });
  const passMat = new THREE.MeshBasicMaterial({
    map: passTexture(),
    transparent: true,
    opacity: 0,
    toneMapped: false,
  });
  const formFace = add(new THREE.Mesh(faceGeo, formMat), pass);
  formFace.position.z = 0.043;
  const passFace = add(new THREE.Mesh(faceGeo, passMat), pass);
  passFace.position.z = 0.045;
  const backFace = add(
    new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ map: passMat.map, toneMapped: false })),
    pass
  );
  backFace.position.z = -0.043;
  backFace.rotation.y = Math.PI;
  const glow = add(
    new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture('#f1c4ff'),
        transparent: true,
        depthWrite: false,
        opacity: 0.8,
      })
    ),
    pass
  );
  glow.scale.setScalar(3.4);
  glow.position.z = -0.1;
  const passLight = add(new THREE.PointLight('#f5c6ff', 2.5, 7, 1.8), pass);
  passLight.position.set(0, 0, 0.8);
  pass.position.copy(routes.rise[0]);
  pass.scale.setScalar(0.001);

  // Trail of soft points following the pass.
  const trailCount = 70;
  const trailPos = new Float32Array(trailCount * 3);
  const trailAlpha = new Float32Array(trailCount);
  const trailSize = new Float32Array(trailCount);
  const trailColor = new Float32Array(trailCount * 3);
  const trailTint = [
    new THREE.Color('#f2a9cb'),
    new THREE.Color('#b8a1ef'),
    new THREE.Color('#f6d27d'),
  ];
  for (let i = 0; i < trailCount; i++) {
    const c = trailTint[i % 3];
    trailColor.set([c.r, c.g, c.b], i * 3);
    trailSize[i] = 0.5 * (1 - i / trailCount) + 0.08;
    trailPos.set([pass.position.x, pass.position.y, pass.position.z], i * 3);
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColor, 3));
  trailGeo.setAttribute('aSize', new THREE.BufferAttribute(trailSize, 1));
  trailGeo.setAttribute('aAlpha', new THREE.BufferAttribute(trailAlpha, 1));
  const trail = add(new THREE.Points(trailGeo, pointsMat), scene);
  trail.frustumCulled = false;

  // Burst of sparks when the pass is sealed.
  const burstCount = 90;
  const burstDir = new Float32Array(burstCount * 3);
  const burstPos = new Float32Array(burstCount * 3);
  const burstAlpha = new Float32Array(burstCount);
  const burstSize = new Float32Array(burstCount);
  const burstColor = new Float32Array(burstCount * 3);
  for (let i = 0; i < burstCount; i++) {
    const d = v(rand() - 0.5, rand() - 0.5, rand() - 0.5)
      .normalize()
      .multiplyScalar(1.5 + rand() * 2.5);
    burstDir.set([d.x, d.y, d.z], i * 3);
    const c = sparklePalette[i % 4];
    burstColor.set([c.r, c.g, c.b], i * 3);
    burstSize[i] = 0.3 + rand() * 0.5;
  }
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
  burstGeo.setAttribute('color', new THREE.BufferAttribute(burstColor, 3));
  burstGeo.setAttribute('aSize', new THREE.BufferAttribute(burstSize, 1));
  burstGeo.setAttribute('aAlpha', new THREE.BufferAttribute(burstAlpha, 1));
  const burst = add(new THREE.Points(burstGeo, pointsMat), scene);
  burst.frustumCulled = false;
  let burstAge = -1;

  // Approval stamps and gate stamp that pop above their buildings.
  const stamp = (pos: THREE.Vector3, fill: string) => {
    const sprite = add(
      new THREE.Sprite(
        new THREE.SpriteMaterial({ map: checkTexture(fill), transparent: true, depthWrite: false })
      ),
      scene
    );
    sprite.position.copy(pos);
    sprite.scale.setScalar(0.001);
    const ring = add(
      new THREE.Mesh(
        new THREE.RingGeometry(0.62, 0.7, 48),
        new THREE.MeshBasicMaterial({
          color: fill,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      ),
      scene
    );
    ring.position.copy(pos);
    return { sprite, ring, value: 0, velocity: 0, ringAge: -1, shown: false };
  };
  const stamps = [
    stamp(v(-3.5, 7.4, -7), '#b9a3f0'),
    stamp(v(5.5, 6.6, -5), '#8fd8b8'),
    stamp(at(GATE, 0, 4.9), '#8fd8b8'),
  ];

  // State.
  let chapter = 0;
  let elapsed = 0;
  let paused = false;
  let passMix = 0;
  let spin = 0;
  let disposed = false;
  let frame = 0;
  const camLook = v(0, 1.5, 0);
  const pointer = new THREE.Vector2();
  const pointerSmooth = new THREE.Vector2();
  const passTarget = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const faceQ = new THREE.Quaternion();
  const spinQ = new THREE.Quaternion();
  const yAxis = v(0, 1, 0);
  const origin = v(0, 0, 0);
  const lookMatrix = new THREE.Matrix4();
  const swayQ = new THREE.Quaternion();
  const sway = new THREE.Euler();
  const morning = new THREE.Color('#fff4e4');
  const golden = new THREE.Color('#ffe2c6');
  let passScaleTarget = 0;
  let last = performance.now();
  let clock = 0;

  const onPointer = (e: PointerEvent) => {
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  const resize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  function plan(t: number) {
    const far = camera.aspect < 0.8 ? 1.75 : camera.aspect < 1.3 ? 1.3 : 1;
    const follow = (offset: THREE.Vector3) =>
      camTarget.copy(passTarget).addScaledVector(offset, far);
    switch (chapter) {
      case 0: {
        passScaleTarget = 0;
        passTarget.copy(routes.rise[0]);
        const a = -0.55 + t * 0.5;
        camTarget.set(Math.sin(a) * 36 * far, 20 - t * 3, Math.cos(a) * 36 * far);
        lookTarget.set(0, 1.5, 0);
        break;
      }
      case 1: {
        const p = easeInOut(Math.min(1, t / 0.75));
        passScaleTarget = t > 0.08 ? 1 : 0;
        passTarget.lerpVectors(routes.rise[0], routes.rise[1], p);
        camTarget.copy(HOSTEL).add(tmp.set(5.5 * far, 4.2 + t * 1.2, 9 * far));
        lookTarget.copy(passTarget).setY(passTarget.y - 0.6);
        break;
      }
      case 2: {
        passScaleTarget = 1;
        const u = profile(t, [
          [0, 0],
          [0.33, 0.5],
          [0.5, 0.5],
          [0.83, 1],
          [1, 1],
        ]);
        routes.approvals.getPoint(u, passTarget);
        follow(tmp.set(7.5, 4.4, 10.5));
        lookTarget.copy(passTarget).setY(passTarget.y - 1);
        break;
      }
      case 3: {
        passScaleTarget = 1.35;
        passTarget.lerpVectors(
          routes.approvals.points[4],
          CENTRE_AIR,
          easeInOut(Math.min(1, t / 0.32))
        );
        const a = 0.35 + t * 0.9;
        camTarget.set(Math.sin(a) * 8.5 * far, 8.4, Math.cos(a) * 8.5 * far);
        lookTarget.set(0, 6.9, 0);
        break;
      }
      case 4: {
        passScaleTarget = 1;
        const u = profile(t, [
          [0, 0],
          [0.3, 0.4],
          [0.55, 0.4],
          [0.86, 1],
          [1, 1],
        ]);
        routes.exit.getPoint(u, passTarget);
        // Film the crossing from beside the road so the pass sweeps through the arch.
        follow(tmp.copy(SIDE).multiplyScalar(9.5).addScaledVector(OUT_DIR, -2.5).setY(4.4));
        lookTarget.copy(passTarget).setY(passTarget.y - 0.5);
        break;
      }
      case 5: {
        passScaleTarget = 1;
        const u = profile(t, [
          [0, 0],
          [0.2, 0.4],
          [0.38, 0.4],
          [0.72, 1],
          [1, 1],
        ]);
        routes.back.getPoint(u, passTarget);
        follow(tmp.set(7, 4.2, 9.5));
        lookTarget.copy(passTarget);
        const w = smooth(0.62, 1, t);
        camTarget.lerp(tmp.set(-8 * far, 21, 33 * far), w);
        lookTarget.lerp(tmp.set(0, 3, 0), w);
        break;
      }
      default: {
        passScaleTarget = 1.25;
        passTarget.copy(CENTRE_AIR);
        const a = 0.2 + clock * 0.05;
        camTarget.set(Math.sin(a) * 30 * far, 17, Math.cos(a) * 30 * far);
        lookTarget.set(0, 3.2, 0);
      }
    }
  }

  function scanning(t: number) {
    if (chapter === 4) return smooth(0.28, 0.33, t) * (1 - smooth(0.55, 0.62, t));
    if (chapter === 5) return smooth(0.18, 0.22, t) * (1 - smooth(0.38, 0.45, t));
    return 0;
  }

  function tick(now: number) {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    // Story time follows the wall clock so the 3D stays in step with the text even on slow GPUs;
    // smoothing uses a capped step (the exponential damping is stable at any step).
    const real = Math.min(1, Math.max(0, (now - last) / 1000));
    const dt = Math.min(0.1, real);
    last = now;
    clock += dt;
    if (!paused && chapter < FINALE) elapsed += real * 1000;
    const duration = chapters[chapter]?.duration ?? 1;
    const t = Math.min(1, elapsed / duration);
    plan(t);

    // Pass motion: follow the planned point with gentle bobbing.
    const bob = Math.sin(clock * 1.6) * 0.12;
    pass.position.lerp(tmp.copy(passTarget).setY(passTarget.y + bob), damp(7, dt));
    const s = THREE.MathUtils.lerp(pass.scale.x, passScaleTarget, damp(4.5, dt));
    pass.scale.setScalar(Math.max(0.001, s));
    // Face the camera, with a seal spin in chapter 4 and a soft sway otherwise.
    const spinTarget =
      chapter === 3 ? smooth(0.25, 0.62, t) * Math.PI * 4 : chapter > 3 ? Math.PI * 4 : 0;
    spin = THREE.MathUtils.lerp(spin, spinTarget, damp(5, dt));
    tmp.copy(camera.position).sub(pass.position);
    faceQ.setFromRotationMatrix(lookMatrix.lookAt(tmp, origin, yAxis));
    spinQ.setFromAxisAngle(yAxis, spin + Math.sin(clock * 0.9) * 0.18);
    faceQ.multiply(spinQ);
    faceQ.multiply(
      swayQ.setFromEuler(sway.set(Math.sin(clock * 1.2) * 0.06, 0, Math.sin(clock * 0.7) * 0.05))
    );
    pass.quaternion.slerp(faceQ, damp(6, dt));
    // Request becomes pass.
    const mixTarget = chapter > 3 || (chapter === 3 && t > 0.36) ? 1 : 0;
    passMix = THREE.MathUtils.lerp(passMix, mixTarget, damp(3.2, dt));
    passMat.opacity = passMix;
    formMat.opacity = 1 - passMix * 0.98;
    (glow.material as THREE.SpriteMaterial).opacity =
      0.55 + passMix * 0.35 + Math.sin(clock * 2) * 0.08;
    if (chapter === 3 && t > 0.36 && burstAge < 0) burstAge = 0;
    if (chapter !== 3) burstAge = -1;

    // Stamps with a springy pop.
    const stampOn = [
      chapter > 2 && chapter < FINALE ? true : chapter === 2 && t > 0.36,
      chapter > 2 && chapter < FINALE ? true : chapter === 2 && t > 0.86,
      (chapter === 4 && t > 0.42 && t < 0.92) || (chapter === 5 && t > 0.3 && t < 0.7),
    ];
    stamps.forEach((st, i) => {
      if (stampOn[i] && !st.shown) st.ringAge = 0;
      st.shown = stampOn[i];
      const target = stampOn[i] ? 1 : 0;
      // Fixed substeps keep the spring stable when frames are long.
      for (let left = dt; left > 0; left -= 1 / 120) {
        const h = Math.min(1 / 120, left);
        st.velocity += (target - st.value) * 160 * h;
        st.velocity *= Math.exp(-13 * h);
        st.value += st.velocity * h;
      }
      const base = i === 2 ? 1.1 : 1.3;
      st.sprite.scale.setScalar(Math.max(0.001, st.value * base));
      st.sprite.position.y += Math.sin(clock * 2 + i) * 0.002;
      st.ring.lookAt(camera.position);
      const ringMat = st.ring.material as THREE.MeshBasicMaterial;
      if (st.ringAge >= 0) {
        st.ringAge += dt;
        const k = st.ringAge / 1.1;
        st.ring.scale.setScalar(1 + k * 2.6);
        ringMat.opacity = Math.max(0, 0.85 * (1 - k));
        if (k >= 1) st.ringAge = -1;
      } else ringMat.opacity = 0;
    });

    // Gate scan.
    const scan = scanning(t);
    gateMat.emissiveIntensity = THREE.MathUtils.lerp(
      gateMat.emissiveIntensity,
      scan * 0.55,
      damp(6, dt)
    );
    gateLight.intensity = THREE.MathUtils.lerp(gateLight.intensity, scan * 6, damp(6, dt));
    (scanLine.material as THREE.MeshBasicMaterial).opacity = scan * 0.85;
    scanLine.position.y = 0.4 + (Math.sin(clock * 3.4) * 0.5 + 0.5) * 2.6;

    // Burst.
    if (burstAge >= 0) {
      burstAge += dt;
      const k = Math.min(1, burstAge / 1.6);
      const reach = 1 - Math.pow(1 - k, 3);
      for (let i = 0; i < burstCount; i++) {
        burstPos[i * 3] = pass.position.x + burstDir[i * 3] * reach;
        burstPos[i * 3 + 1] = pass.position.y + burstDir[i * 3 + 1] * reach;
        burstPos[i * 3 + 2] = pass.position.z + burstDir[i * 3 + 2] * reach;
        burstAlpha[i] = (1 - k) * 0.95;
      }
    } else burstAlpha.fill(0);
    burstGeo.attributes.position.needsUpdate = true;
    burstGeo.attributes.aAlpha.needsUpdate = true;

    // Trail.
    trailPos.copyWithin(3, 0, (trailCount - 1) * 3);
    trailPos[0] = pass.position.x;
    trailPos[1] = pass.position.y;
    trailPos[2] = pass.position.z;
    const visible = Math.min(1, pass.scale.x);
    for (let i = 0; i < trailCount; i++) trailAlpha[i] = (1 - i / trailCount) * 0.75 * visible;
    trailGeo.attributes.position.needsUpdate = true;
    trailGeo.attributes.aAlpha.needsUpdate = true;

    // Sparkles drift; clouds glide.
    for (let i = 0; i < sparkleCount; i++) {
      const b = i * 3;
      sparklePos[b] = sparkleBase[b] + Math.sin(clock * 0.25 + i) * 0.6;
      sparklePos[b + 1] = sparkleBase[b + 1] + Math.sin(clock * 0.4 + i * 1.7) * 0.5;
      sparklePos[b + 2] = sparkleBase[b + 2] + Math.cos(clock * 0.22 + i) * 0.6;
    }
    sparkleGeo.attributes.position.needsUpdate = true;
    pointsMat.uniforms.uTime.value = clock;
    clouds.children.forEach((c) => {
      // Orbit slowly around the campus so clouds never drift into view of the close-ups.
      const r = Math.hypot(c.position.x, c.position.z);
      const a = Math.atan2(c.position.z, c.position.x) + (c.userData.speed * dt) / r;
      c.position.x = Math.cos(a) * r;
      c.position.z = Math.sin(a) * r;
    });

    // The sun drifts from morning to golden hour as the story unfolds.
    const day = Math.min(1, (chapter + t) / FINALE);
    sun.position.set(-18 + day * 34, 26 - day * 6, 14 - day * 4);
    sun.color.lerpColors(morning, golden, day);

    // Camera: heavily damped toward the plan, with a whisper of pointer parallax.
    pointerSmooth.lerp(pointer, damp(2, dt));
    camTarget.x += pointerSmooth.x * 1.2;
    camTarget.y -= pointerSmooth.y * 0.8;
    camera.position.lerp(camTarget, damp(1.9, dt));
    camLook.lerp(lookTarget, damp(2.6, dt));
    camera.lookAt(camLook);

    renderer.render(scene, camera);
  }
  frame = requestAnimationFrame(tick);

  return {
    setChapter(index) {
      if (index === chapter) return;
      chapter = Math.max(0, Math.min(FINALE, index));
      elapsed = 0;
    },
    setPaused(value) {
      paused = value;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointermove', onPointer);
      disposeTree(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
