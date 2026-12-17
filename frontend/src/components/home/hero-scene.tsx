'use client';

import * as React from 'react';
import * as THREE from 'three';

/**
 * Decorative Three.js scene for the home page: customer, sales and issue data
 * flowing along spokes into one central database core.
 * - Pauses when off-screen or the tab is hidden
 * - Renders a single still frame when the user prefers reduced motion
 * - Re-colours itself when the light/dark theme changes
 */

interface Palette {
  core: string;
  shell: string;
  glow: string;
  spoke: string;
  categories: [string, string, string]; // customers, sales, issues
  spokeOpacity: number;
  ringOpacity: number;
  glowOpacity: number;
}

// Same categorical order as the charts (blue, orange, aqua), stepped for each surface.
const LIGHT: Palette = {
  core: '#3b51c9',
  shell: '#3b51c9',
  glow: '#6f84f0',
  spoke: '#7c8db5',
  categories: ['#2a78d6', '#eb6834', '#1baf7a'],
  spokeOpacity: 0.16,
  ringOpacity: 0.32,
  glowOpacity: 0.28,
};
const DARK: Palette = {
  core: '#8193f5',
  shell: '#9aa8f7',
  glow: '#6f84f0',
  spoke: '#8a97c4',
  categories: ['#3987e5', '#d95926', '#199e70'],
  spokeOpacity: 0.14,
  ringOpacity: 0.38,
  glowOpacity: 0.45,
};

const SPOKES = 54;
const PARTICLES_PER_SPOKE = 3;
const OUTER_RADIUS = 3.15;
const CORE_RADIUS = 0.85;

function roundSprite(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Evenly distributed directions on a sphere. */
function fibonacciSphere(n: number): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const theta = golden * i;
    points.push(new THREE.Vector3(Math.cos(theta) * r, y * 0.82, Math.sin(theta) * r).normalize());
  }
  return points;
}

function ring(radius: number, segments = 160): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
}

const isDarkTheme = () => document.documentElement.classList.contains('dark');

export default function HeroScene({ className }: { className?: string }) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const root = new THREE.Group();
    scene.add(root);

    scene.add(new THREE.AmbientLight(0xffffff, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 4, 5);
    scene.add(key);

    const sprite = roundSprite();
    const disposables: { dispose(): void }[] = [sprite];
    const track = <T extends { dispose(): void }>(x: T) => {
      disposables.push(x);
      return x;
    };

    // ── Core: the central database ──
    const coreMat = track(new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.15 }));
    const core = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.62, 4)), coreMat);
    root.add(core);

    const shellMat = track(new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6 }));
    const shell = new THREE.LineSegments(track(new THREE.EdgesGeometry(track(new THREE.IcosahedronGeometry(0.98, 1)))), shellMat);
    root.add(shell);

    const glowMat = track(new THREE.SpriteMaterial({ map: sprite, transparent: true, depthWrite: false }));
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(3.4);
    root.add(glow);

    // ── Orbit rings with satellites (one per data category) ──
    const ringDefs = [
      { radius: 1.55, tilt: [0.35, 0, 0.2], speed: 0.32, satellites: 5 },
      { radius: 2.05, tilt: [-0.55, 0, -0.35], speed: -0.22, satellites: 4 },
      { radius: 2.55, tilt: [1.15, 0, 0.5], speed: 0.16, satellites: 3 },
    ];
    const ringMats: THREE.LineBasicMaterial[] = [];
    const satMats: THREE.MeshStandardMaterial[] = [];
    const ringGroups = ringDefs.map((def) => {
      const group = new THREE.Group();
      group.rotation.set(def.tilt[0], def.tilt[1], def.tilt[2]);
      const lineMat = track(new THREE.LineBasicMaterial({ transparent: true }));
      ringMats.push(lineMat);
      group.add(new THREE.Line(track(ring(def.radius)), lineMat));
      const satMat = track(new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 }));
      satMats.push(satMat);
      const satGeo = track(new THREE.SphereGeometry(0.075, 16, 16));
      const spinner = new THREE.Group();
      for (let i = 0; i < def.satellites; i++) {
        const a = (i / def.satellites) * Math.PI * 2;
        const s = new THREE.Mesh(satGeo, satMat);
        s.position.set(Math.cos(a) * def.radius, 0, Math.sin(a) * def.radius);
        spinner.add(s);
      }
      group.add(spinner);
      root.add(group);
      return { group, spinner, speed: def.speed };
    });

    // ── Spokes from outer records to the core ──
    const directions = fibonacciSphere(SPOKES);
    const spokePositions = new Float32Array(SPOKES * 6);
    directions.forEach((d, i) => {
      spokePositions.set([d.x * CORE_RADIUS, d.y * CORE_RADIUS, d.z * CORE_RADIUS, d.x * OUTER_RADIUS, d.y * OUTER_RADIUS, d.z * OUTER_RADIUS], i * 6);
    });
    const spokeMat = track(new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
    root.add(new THREE.LineSegments(track(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spokePositions, 3))), spokeMat));

    // Outer record nodes, coloured by category (fixed per spoke).
    const categoryOf = (i: number) => i % 3;
    const nodePositions = new Float32Array(SPOKES * 3);
    const nodeColors = new Float32Array(SPOKES * 3);
    directions.forEach((d, i) => nodePositions.set([d.x * OUTER_RADIUS, d.y * OUTER_RADIUS, d.z * OUTER_RADIUS], i * 3));
    const nodeGeo = track(new THREE.BufferGeometry());
    nodeGeo.setAttribute('position', new THREE.BufferAttribute(nodePositions, 3));
    nodeGeo.setAttribute('color', new THREE.BufferAttribute(nodeColors, 3));
    const nodeMat = track(new THREE.PointsMaterial({ size: 0.16, map: sprite, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.05 }));
    root.add(new THREE.Points(nodeGeo, nodeMat));

    // Particles travelling inward along the spokes.
    const count = SPOKES * PARTICLES_PER_SPOKE;
    const phase = new Float32Array(count);
    const speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      phase[i] = (i % PARTICLES_PER_SPOKE) / PARTICLES_PER_SPOKE + Math.random() * 0.25;
      speed[i] = 0.11 + Math.random() * 0.09;
    }
    const particlePositions = new Float32Array(count * 3);
    const particleColors = new Float32Array(count * 3);
    const particleGeo = track(new THREE.BufferGeometry());
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    particleGeo.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));
    const particleMat = track(new THREE.PointsMaterial({ size: 0.085, map: sprite, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.05 }));
    root.add(new THREE.Points(particleGeo, particleMat));

    const placeParticles = () => {
      for (let i = 0; i < count; i++) {
        const d = directions[Math.floor(i / PARTICLES_PER_SPOKE)];
        const t = phase[i] % 1; // 0 = outer node, 1 = core
        const r = OUTER_RADIUS - (OUTER_RADIUS - CORE_RADIUS) * t;
        particlePositions[i * 3] = d.x * r;
        particlePositions[i * 3 + 1] = d.y * r;
        particlePositions[i * 3 + 2] = d.z * r;
      }
      particleGeo.attributes.position.needsUpdate = true;
    };

    // ── Theme ──
    const applyTheme = () => {
      const p = isDarkTheme() ? DARK : LIGHT;
      const cats = p.categories.map((c) => new THREE.Color(c));
      coreMat.color.set(p.core);
      coreMat.emissive.set(p.core).multiplyScalar(isDarkTheme() ? 0.45 : 0.18);
      shellMat.color.set(p.shell);
      glowMat.color.set(p.glow);
      glowMat.opacity = p.glowOpacity;
      spokeMat.color.set(p.spoke);
      spokeMat.opacity = p.spokeOpacity;
      ringMats.forEach((m, i) => {
        m.color.copy(cats[i]);
        m.opacity = p.ringOpacity;
      });
      satMats.forEach((m, i) => {
        m.color.copy(cats[i]);
        m.emissive.copy(cats[i]).multiplyScalar(0.25);
      });
      for (let i = 0; i < SPOKES; i++) cats[categoryOf(i)].toArray(nodeColors, i * 3);
      for (let i = 0; i < count; i++) cats[categoryOf(Math.floor(i / PARTICLES_PER_SPOKE))].toArray(particleColors, i * 3);
      nodeGeo.attributes.color.needsUpdate = true;
      particleGeo.attributes.color.needsUpdate = true;
    };
    applyTheme();
    placeParticles();

    // ── Sizing ──
    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = `${width}px`;
      renderer.domElement.style.height = `${height}px`;
      camera.aspect = width / height;
      // Keep the whole scene in view on narrow containers.
      camera.position.set(0, 0.4, camera.aspect < 1 ? 9.5 / camera.aspect : 9.5);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
    };
    resize();

    // ── Interaction & animation ──
    const pointer = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointer.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last = performance.now();
    let elapsed = 0;
    let baseRotation = 0.6;

    const frame = () => {
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      elapsed += dt;
      baseRotation += dt * 0.07;
      root.rotation.y += (baseRotation + pointer.x * 0.35 - root.rotation.y) * 0.05;
      root.rotation.x += (0.12 + pointer.y * 0.18 - root.rotation.x) * 0.05;
      shell.rotation.y -= dt * 0.25;
      shell.rotation.x += dt * 0.08;
      core.scale.setScalar(1 + Math.sin(elapsed * 1.6) * 0.025);
      ringGroups.forEach((r) => (r.spinner.rotation.y += dt * r.speed));
      for (let i = 0; i < count; i++) phase[i] += dt * speed[i];
      placeParticles();
      renderer.render(scene, camera);
    };

    let visible = true;
    const sync = () => {
      const run = visible && !document.hidden && !reducedMotion;
      last = performance.now();
      renderer.setAnimationLoop(run ? frame : null);
      if (!run) renderer.render(scene, camera);
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    io.observe(container);
    document.addEventListener('visibilitychange', sync);

    const ro = new ResizeObserver(() => {
      resize();
      renderer.render(scene, camera);
    });
    ro.observe(container);

    const themeObserver = new MutationObserver(() => {
      applyTheme();
      renderer.render(scene, camera);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    sync();

    return () => {
      renderer.setAnimationLoop(null);
      io.disconnect();
      ro.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pointermove', onPointerMove);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div ref={containerRef} className={className} aria-hidden="true">
      {failed && <div className="from-primary/25 via-chart-1/10 size-full rounded-full bg-radial to-transparent" />}
    </div>
  );
}
