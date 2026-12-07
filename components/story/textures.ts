import * as THREE from 'three';

const FONT = '"Inter", "Segoe UI", Arial, sans-serif';

function canvas(width: number, height: number) {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  const ctx = el.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  return { el, ctx };
}

function texture(el: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Deterministic pseudo-random generator so the campus layout and QR art never jump between renders. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** The "request" face: a soft paper form being filled in. */
export function formTexture() {
  const { el, ctx } = canvas(512, 704);
  const bg = ctx.createLinearGradient(0, 0, 0, 704);
  bg.addColorStop(0, '#fffdf8');
  bg.addColorStop(1, '#fbf4ff');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 704);
  ctx.fillStyle = '#efe6ff';
  ctx.beginPath();
  ctx.roundRect(28, 28, 456, 92, 22);
  ctx.fill();
  ctx.fillStyle = '#8b74c9';
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText('CampusFlow', 56, 87);
  ctx.fillStyle = '#f4a9c6';
  ctx.beginPath();
  ctx.arc(440, 74, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6f5f8f';
  ctx.font = `600 40px ${FONT}`;
  ctx.fillText('Hostel leave', 40, 190);
  ctx.fillStyle = '#a99cbf';
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText('A little time away from campus', 40, 228);
  const rows: [string, number][] = [
    ['From', 0.62],
    ['Until', 0.55],
    ['Destination', 0.78],
    ['Reason', 0.9],
  ];
  rows.forEach(([label, fill], i) => {
    const y = 270 + i * 84;
    ctx.fillStyle = '#b3a6c8';
    ctx.font = `600 18px ${FONT}`;
    ctx.fillText(label.toUpperCase(), 40, y);
    ctx.fillStyle = '#f3eefa';
    ctx.beginPath();
    ctx.roundRect(40, y + 14, 432, 42, 12);
    ctx.fill();
    ctx.fillStyle = i % 2 ? '#f9d3e2' : '#e3d8fa';
    ctx.beginPath();
    ctx.roundRect(54, y + 29, 404 * fill, 12, 6);
    ctx.fill();
  });
  const btn = ctx.createLinearGradient(40, 0, 472, 0);
  btn.addColorStop(0, '#a18be0');
  btn.addColorStop(1, '#f0a9c7');
  ctx.fillStyle = btn;
  ctx.beginPath();
  ctx.roundRect(40, 616, 432, 60, 18);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 24px ${FONT}`;
  ctx.fillText('Submit request  →', 150, 654);
  return texture(el);
}

function qr(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const n = 23;
  const cell = size / n;
  const rand = seeded(7);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(x - 18, y - 18, size + 36, size + 36, 26);
  ctx.fill();
  ctx.fillStyle = '#5e4f86';
  const finder = (fx: number, fy: number) => {
    ctx.fillRect(x + fx * cell, y + fy * cell, cell * 7, cell * 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + (fx + 1) * cell, y + (fy + 1) * cell, cell * 5, cell * 5);
    ctx.fillStyle = '#5e4f86';
    ctx.fillRect(x + (fx + 2) * cell, y + (fy + 2) * cell, cell * 3, cell * 3);
  };
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const inFinder = (i < 8 && j < 8) || (i > n - 9 && j < 8) || (i < 8 && j > n - 9);
      if (!inFinder && rand() > 0.52) {
        ctx.beginPath();
        ctx.roundRect(x + i * cell + 1, y + j * cell + 1, cell - 2, cell - 2, 3);
        ctx.fill();
      }
    }
  finder(0, 0);
  finder(n - 7, 0);
  finder(0, n - 7);
}

/** The "pass" face: an issued gatepass with a QR credential. */
export function passTexture() {
  const { el, ctx } = canvas(512, 704);
  const bg = ctx.createLinearGradient(0, 0, 512, 704);
  bg.addColorStop(0, '#d9ccfa');
  bg.addColorStop(0.55, '#f8d2e3');
  bg.addColorStop(1, '#fde9b4');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 704);
  ctx.fillStyle = '#ffffff66';
  ctx.beginPath();
  ctx.arc(470, 40, 150, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5e4f86';
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText('CAMPUSFLOW', 44, 74);
  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = '#7d6aa8';
  ctx.fillText('DIGITAL GATEPASS', 44, 106);
  qr(ctx, 106, 160, 300);
  ctx.fillStyle = '#5e4f86';
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText('Approved', 44, 560);
  ctx.font = `500 20px ${FONT}`;
  ctx.fillStyle = '#7d6aa8';
  ctx.fillText('Faculty ✓   Warden ✓', 44, 596);
  ctx.setLineDash([10, 10]);
  ctx.strokeStyle = '#8f7cc066';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(40, 624);
  ctx.lineTo(472, 624);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = `700 17px ${FONT}`;
  ctx.fillStyle = '#7d6aa8';
  ctx.fillText('SINGLE USE · SHORT LIVED', 44, 664);
  return texture(el);
}

/** A round stamp with a check mark, used for approvals and verified movements. */
export function checkTexture(fill: string, stroke = '#ffffff') {
  const { el, ctx } = canvas(256, 256);
  const g = ctx.createRadialGradient(128, 110, 20, 128, 128, 120);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, fill);
  g.addColorStop(1, fill);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 128, 112, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffffaa';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(80, 132);
  ctx.lineTo(114, 166);
  ctx.lineTo(178, 96);
  ctx.stroke();
  return texture(el);
}

/** A soft radial glow, tinted. */
export function glowTexture(color: string) {
  const { el, ctx } = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, color);
  g.addColorStop(0.35, `${color}88`);
  g.addColorStop(1, `${color}00`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return texture(el);
}

/** Point-sprite material with per-point colour, size and alpha; soft round particles. */
export function softPointsMaterial(pixelRatio: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: pixelRatio } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 color;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float twinkle = 0.75 + 0.25 * sin(uTime * 1.7 + position.x * 3.1 + position.z * 1.7);
        gl_PointSize = aSize * uPixelRatio * (260.0 / -mv.z) * twinkle;
        vAlpha = aAlpha;
        vColor = color;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d) * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor, a);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Free every GPU resource below an object. */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  });
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const smooth = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
/** Frame-rate independent exponential damping factor. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
