// 3D cash-flow landscape of the swap book, built live from the database.
// X = payment month, Z = trade, height = net cash for that trade in that month
// (up/blue = we receive, down/red = we pay). Lazy-loaded so three.js only
// downloads when someone opens this page.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

export interface FlowPoint {
  trade_ref: string;
  counterparty: string;
  status: string;
  month: string;        // YYYY-MM-01
  net: number;          // + receive / - pay
  kind: 'SETTLED' | 'KNOWN' | 'PROJECTED' | 'FAILED';
}

const RECEIVE = new THREE.Color('#257de0'); // validated diverging pair (blue)
const PAY = new THREE.Color('#ec4647');     // (red)

const monthIndex = (m: string) => { const [y, mo] = m.split('-').map(Number); return y * 12 + (mo - 1); };

export function mountLandscape(host: HTMLElement, tip: HTMLElement, points: FlowPoint[], businessDate: string,
  onPick: (ref: string) => void): () => void {
  const canvasHost = document.createElement('div');
  canvasHost.className = 'scene';
  host.appendChild(canvasHost);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  } catch {
    canvasHost.innerHTML = '<div class="alert warn">Your browser could not start WebGL, so the 3D view is unavailable. The table below shows the same data.</div>';
    return () => {};
  }
  const W = () => canvasHost.clientWidth, H = () => canvasHost.clientHeight;
  renderer.setPixelRatio(Math.max(Math.min(window.devicePixelRatio, 2), 1.5));
  renderer.setSize(W(), H());
  renderer.setClearColor('#f7f9fc');
  canvasHost.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.setSize(W(), H());
  labels.domElement.className = 'scene-labels';
  canvasHost.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, W() / H(), 0.1, 2000);

  // ---- layout
  const trades = [...new Set(points.map((p) => p.trade_ref))].sort();
  const m0 = Math.min(...points.map((p) => monthIndex(p.month)));
  const m1 = Math.max(...points.map((p) => monthIndex(p.month)));
  const X_STEP = 0.42, Z_STEP = 3.0, BAR_W = 0.34, BAR_D = 1.5;
  const maxAbs = Math.max(...points.map((p) => Math.abs(p.net)), 1);
  const H_SCALE = 9 / maxAbs;
  const xOf = (m: string) => (monthIndex(m) - m0) * X_STEP;
  const zOf = (ref: string) => trades.indexOf(ref) * Z_STEP;
  const width = (m1 - m0) * X_STEP, depth = (trades.length - 1) * Z_STEP;

  scene.add(new THREE.HemisphereLight('#ffffff', '#9fb0c4', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.position.set(-20, 40, 30);
  scene.add(sun);

  // floor + zero plane grid
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width + 6, depth + 6),
    new THREE.MeshBasicMaterial({ color: '#e8edf3', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(width / 2, 0, depth / 2);
  scene.add(floor);
  const lineMat = new THREE.LineBasicMaterial({ color: '#c3ceda' });
  const addLine = (a: THREE.Vector3, b: THREE.Vector3, mat = lineMat) =>
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), mat));

  const label = (text: string, pos: THREE.Vector3, cls = 'lbl') => {
    const el = document.createElement('div'); el.className = cls; el.textContent = text;
    const o = new CSS2DObject(el); o.position.copy(pos); scene.add(o);
  };

  // trade rows + labels
  trades.forEach((t) => {
    const z = zOf(t);
    addLine(new THREE.Vector3(-1, 0, z), new THREE.Vector3(width + 1, 0, z));
    label(t, new THREE.Vector3(-1.5, 0, z), 'lbl lbl-trade lbl-left');
    label(t, new THREE.Vector3(width + 1.5, 0, z), 'lbl lbl-trade lbl-right');
  });
  // year ticks
  for (let y = Math.ceil(m0 / 12); y * 12 <= m1; y++) {
    const x = (y * 12 - m0) * X_STEP;
    addLine(new THREE.Vector3(x, 0, -1.5), new THREE.Vector3(x, 0, depth + 1.5));
    label(String(y), new THREE.Vector3(x, 0, depth + 3), 'lbl lbl-year');
  }
  // today plane
  const today = businessDate.slice(0, 7) + '-01';
  const tx = xOf(today) + ((Number(businessDate.slice(8, 10)) - 1) / 30) * X_STEP;
  const todayPlane = new THREE.Mesh(new THREE.PlaneGeometry(depth + 4, 22),
    new THREE.MeshBasicMaterial({ color: '#0f2a4a', transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
  todayPlane.rotation.y = Math.PI / 2;
  todayPlane.position.set(tx, 0, depth / 2);
  scene.add(todayPlane);
  addLine(new THREE.Vector3(tx, 0, -2), new THREE.Vector3(tx, 0, depth + 2), new THREE.LineBasicMaterial({ color: '#0f2a4a' }));
  label(`Today ${businessDate}`, new THREE.Vector3(tx, 10.5, -2), 'lbl lbl-today');

  // ---- bars: two instanced meshes (actual cash vs projected), colour by direction
  const geo = new THREE.BoxGeometry(BAR_W, 1, BAR_D);
  geo.translate(0, 0.5, 0); // anchor at the baseline
  const groups: Record<'solid' | 'proj', FlowPoint[]> = {
    solid: points.filter((p) => p.kind !== 'PROJECTED'),
    proj: points.filter((p) => p.kind === 'PROJECTED'),
  };
  const meshes: { mesh: THREE.InstancedMesh; pts: FlowPoint[] }[] = [];
  const dummy = new THREE.Object3D();
  (['solid', 'proj'] as const).forEach((g) => {
    const pts = groups[g];
    if (!pts.length) return;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05, transparent: g === 'proj', opacity: g === 'proj' ? 0.55 : 1 });
    const mesh = new THREE.InstancedMesh(geo, mat, pts.length);
    pts.forEach((p, i) => {
      const h = Math.max(Math.abs(p.net) * H_SCALE, 0.04);
      dummy.position.set(xOf(p.month), 0, zOf(p.trade_ref));
      dummy.scale.set(1, p.net >= 0 ? h : -h, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, p.kind === 'FAILED' ? new THREE.Color('#fbb315') : p.net >= 0 ? RECEIVE : PAY);
    });
    scene.add(mesh);
    meshes.push({ mesh, pts });
    // crisp outline on every bar so neighbours stay distinct when zoomed out
    const edges = new THREE.EdgesGeometry(geo);
    const pos: number[] = [];
    const ea = edges.attributes.position as THREE.BufferAttribute;
    const m4 = new THREE.Matrix4(); const v = new THREE.Vector3();
    pts.forEach((_, i) => {
      mesh.getMatrixAt(i, m4);
      for (let k = 0; k < ea.count; k++) { v.fromBufferAttribute(ea, k).applyMatrix4(m4); pos.push(v.x, v.y, v.z); }
    });
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    scene.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: g === 'proj' ? '#7f93ab' : '#1c2430', transparent: true, opacity: g === 'proj' ? 0.35 : 0.45 })));
  });

  // ---- camera + controls
  const center = new THREE.Vector3(width / 2, 0, depth / 2);
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  const dist = ((width / 2 + 7) / Math.tan(hfov / 2)) * 1.08;
  camera.position.set(center.x - width * 0.08, dist * 0.62, center.z + dist * 0.8);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(center);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 10;
  controls.maxDistance = 160;
  controls.update();

  // ---- hover + click
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let hovered: FlowPoint | null = null;
  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  const onMove = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    hovered = null;
    for (const { mesh, pts } of meshes) {
      const hit = ray.intersectObject(mesh)[0];
      if (hit && hit.instanceId !== undefined) { hovered = pts[hit.instanceId]; break; }
    }
    if (hovered) {
      const p = hovered;
      tip.innerHTML = `<b>${p.trade_ref}</b> · ${p.counterparty}<br/>${p.month.slice(0, 7)}: ${p.net >= 0 ? 'receive' : 'pay'} <b>${fmt(Math.abs(p.net))}</b><br/>
        <span>${{ SETTLED: 'Settled', KNOWN: 'Amount fixed, not yet paid', PROJECTED: 'Projected at latest fixing', FAILED: 'Payment failed' }[p.kind]}</span>`;
      tip.style.display = 'block';
      tip.style.left = `${e.clientX - r.left + 14}px`;
      tip.style.top = `${e.clientY - r.top + 14}px`;
      renderer.domElement.style.cursor = 'pointer';
    } else {
      tip.style.display = 'none';
      renderer.domElement.style.cursor = 'grab';
    }
  };
  let downAt = 0;
  const onDown = () => { downAt = performance.now(); };
  const onUp = () => { if (hovered && performance.now() - downAt < 250) onPick(hovered.trade_ref); };
  renderer.domElement.addEventListener('pointermove', onMove);
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('pointerup', onUp);
  renderer.domElement.addEventListener('pointerleave', () => (tip.style.display = 'none'));

  const onResize = () => {
    camera.aspect = W() / H(); camera.updateProjectionMatrix();
    renderer.setSize(W(), H()); labels.setSize(W(), H());
  };
  window.addEventListener('resize', onResize);

  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    controls.update();
    renderer.render(scene, camera);
    labels.render(scene, camera);
  };
  loop();

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    controls.dispose();
    meshes.forEach(({ mesh }) => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); });
    renderer.dispose();
    canvasHost.remove();
  };
}
