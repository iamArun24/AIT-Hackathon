import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  checkTexture,
  damp,
  disposeTree,
  formTexture,
  glowTexture,
  passTexture,
  seeded,
  softPointsMaterial,
} from './textures';

export type FloatingVariant = 'hero' | 'auth';

/** A small transparent scene: a floating gatepass with orbiting rings and pastel spheres. */
export function createFloatingScene(container: HTMLElement, variant: FloatingVariant) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.domElement.className = 'floating-canvas';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(variant === 'auth' ? 38 : 34, 1, 0.1, 100);
  camera.position.set(0, 0, variant === 'auth' ? 11 : 8);
  scene.add(new THREE.HemisphereLight('#fbf5ff', '#ffe9df', 2.2));
  const key = new THREE.DirectionalLight('#fff3e6', 2.2);
  key.position.set(3, 5, 6);
  scene.add(key);
  const rim = new THREE.PointLight('#f5b8d8', 14, 20, 1.6);
  rim.position.set(-3, -1, 3);
  scene.add(rim);

  const root = new THREE.Group();
  scene.add(root);

  const card = (map: THREE.Texture, w: number) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new RoundedBoxGeometry(w, w * 1.36, 0.08, 4, 0.09),
      new THREE.MeshStandardMaterial({
        color: '#fffaff',
        roughness: 0.3,
        emissive: '#efe6ff',
        emissiveIntensity: 0.3,
      })
    );
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.92, w * 1.27),
      new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false })
    );
    face.position.z = 0.045;
    g.add(body, face);
    return g;
  };

  const pass = card(passTexture(), variant === 'auth' ? 2.3 : 1.75);
  pass.rotation.set(-0.08, -0.32, 0.12);
  root.add(pass);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture('#efc6ff'),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    })
  );
  glow.scale.setScalar(variant === 'auth' ? 7 : 5.4);
  glow.position.z = -0.6;
  root.add(glow);

  let form: THREE.Group | null = null;
  if (variant === 'auth') {
    form = card(formTexture(), 1.7);
    form.position.set(-2.3, 1.6, -1.6);
    form.rotation.set(0.1, 0.45, -0.18);
    root.add(form);
  }

  const stamp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: checkTexture('#8fd8b8'), transparent: true, depthWrite: false })
  );
  stamp.scale.setScalar(variant === 'auth' ? 0.95 : 0.7);
  stamp.position.set(variant === 'auth' ? 1.35 : 1.0, variant === 'auth' ? 1.55 : 1.2, 0.5);
  root.add(stamp);

  const rings = [
    { color: '#c9b5f4', radius: variant === 'auth' ? 3.0 : 2.3, tilt: [1.15, 0.2], speed: 0.18 },
    { color: '#f6b9d2', radius: variant === 'auth' ? 3.6 : 2.75, tilt: [1.35, -0.5], speed: -0.12 },
  ].map((r) => {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(r.radius, 0.022, 10, 160),
      new THREE.MeshBasicMaterial({ color: r.color, transparent: true, opacity: 0.85 })
    );
    mesh.rotation.set(r.tilt[0], r.tilt[1], 0);
    root.add(mesh);
    return { mesh, speed: r.speed };
  });

  const orbs = [
    { color: '#fbe3a0', size: 0.28, radius: 2.3, speed: 0.5, phase: 0, ring: 0 },
    { color: '#bfe8d5', size: 0.2, radius: 2.75, speed: -0.36, phase: 2, ring: 1 },
    { color: '#f8c3d9', size: 0.24, radius: 2.3, speed: 0.5, phase: 3.3, ring: 0 },
    { color: '#d5c6f7', size: 0.16, radius: 2.75, speed: -0.36, phase: 4.6, ring: 1 },
  ].map((o) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(o.size * (variant === 'auth' ? 1.3 : 1), 32, 20),
      new THREE.MeshStandardMaterial({
        color: o.color,
        roughness: 0.25,
        emissive: o.color,
        emissiveIntensity: 0.25,
      })
    );
    root.add(mesh);
    return { mesh, ...o, radius: o.radius * (variant === 'auth' ? 1.3 : 1) };
  });

  // Soft sparkles around the composition.
  const rand = seeded(11);
  const count = variant === 'auth' ? 140 : 70;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const alpha = new Float32Array(count);
  const palette = ['#c8b5f5', '#f6b7d0', '#f6d27d', '#9fdcbf', '#ffffff'].map(
    (c) => new THREE.Color(c)
  );
  const spread = variant === 'auth' ? 9 : 6;
  for (let i = 0; i < count; i++) {
    pos.set(
      [(rand() - 0.5) * spread, (rand() - 0.5) * spread * 0.8, (rand() - 0.5) * 4 - 1],
      i * 3
    );
    const c = palette[i % palette.length];
    col.set([c.r, c.g, c.b], i * 3);
    size[i] = 0.06 + rand() * 0.12;
    alpha[i] = 0.5 + rand() * 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  const pointsMat = softPointsMaterial(pixelRatio);
  const sparkles = new THREE.Points(geo, pointsMat);
  root.add(sparkles);

  const pointer = new THREE.Vector2();
  const smoothPointer = new THREE.Vector2();
  const onPointer = (e: PointerEvent) => {
    const r = container.getBoundingClientRect();
    pointer.set(
      THREE.MathUtils.clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1.5, 1.5),
      THREE.MathUtils.clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1.5, 1.5)
    );
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  const resize = () => {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the composition framed when the box is narrow.
    camera.position.z = (variant === 'auth' ? 11 : 8) * Math.max(1, 1.1 / camera.aspect);
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  let onScreen = true;
  const visibility = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
  });
  visibility.observe(container);

  let frame = 0;
  let last = performance.now();
  let clock = 0;
  let disposed = false;
  let intro = 0;
  const tick = (now: number) => {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!onScreen || document.hidden) return;
    clock += dt;
    intro = Math.min(1, intro + dt / 1.6);
    const ease = 1 - Math.pow(1 - intro, 4);
    root.scale.setScalar(0.6 + ease * 0.4);

    smoothPointer.lerp(pointer, damp(3, dt));
    root.rotation.y = THREE.MathUtils.lerp(root.rotation.y, smoothPointer.x * 0.35, damp(4, dt));
    root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, smoothPointer.y * 0.2, damp(4, dt));

    pass.position.y = Math.sin(clock * 1.1) * 0.14;
    pass.rotation.y = -0.32 + Math.sin(clock * 0.6) * 0.16;
    pass.rotation.z = 0.12 + Math.sin(clock * 0.8) * 0.04;
    if (form) {
      form.position.y = 1.6 + Math.sin(clock * 0.9 + 1) * 0.16;
      form.rotation.y = 0.45 + Math.sin(clock * 0.5 + 2) * 0.12;
    }
    stamp.position.y = (variant === 'auth' ? 1.55 : 1.2) + Math.sin(clock * 1.7) * 0.08;
    const pop = Math.min(1, Math.max(0, (intro - 0.45) / 0.4));
    const spring = 1 + Math.sin(pop * Math.PI) * 0.25;
    stamp.scale.setScalar((variant === 'auth' ? 0.95 : 0.7) * pop * spring + 0.0001);
    (glow.material as THREE.SpriteMaterial).opacity = 0.7 + Math.sin(clock * 1.4) * 0.12;
    rings.forEach((r) => (r.mesh.rotation.z += r.speed * dt));
    orbs.forEach((o) => {
      const ring = rings[o.ring].mesh;
      const a = clock * o.speed + o.phase;
      o.mesh.position
        .set(Math.cos(a) * o.radius, Math.sin(a) * o.radius, 0)
        .applyEuler(ring.rotation);
    });
    sparkles.rotation.z = clock * 0.02;
    pointsMat.uniforms.uTime.value = clock;
    renderer.render(scene, camera);
  };
  frame = requestAnimationFrame(tick);

  return {
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      visibility.disconnect();
      window.removeEventListener('pointermove', onPointer);
      disposeTree(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
