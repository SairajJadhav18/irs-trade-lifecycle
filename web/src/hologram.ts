// "Swap hologram": one swap from the live book drawn as a floating wireframe
// projection. The tube is the notional, cyan spokes above it are the fixed
// leg's coupons, magenta spokes below are the floating leg's, the white ring
// is today, and the pulsing rings mark the next payment. Lazy-loaded with
// three.js so the rest of the demo does not pay for it.
import * as THREE from 'three';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export interface HoloFlow {
  leg: 'FIXED' | 'FLOAT';
  payment_date: string; // YYYY-MM-DD
  amount: number;       // absolute cash amount
  status: 'SETTLED' | 'FIXED' | 'PROJECTED';
}

export interface HoloSwap {
  ref: string;
  effective: string;
  maturity: string;
  businessDate: string;
  nextPayment: string | null;
  fixedLabel: string;  // e.g. "FIXED 3.150% · we pay"
  floatLabel: string;
  flows: HoloFlow[];
}

export interface HoloHandle {
  setMotion(on: boolean): void;
  dispose(): void;
}

export const CYAN = '#3ef2ff';
export const MAGENTA = '#ff4fd8';

const day = (d: string) => Date.parse(d + 'T00:00:00Z') / 86_400_000;

// Line material shared by every wireframe: vertex colours, horizontal scan
// lines that drift upward, a bright band sweeping through the model, and a
// global flicker. Additive so overlapping lines bloom together.
function holoLineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFlicker: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec3 vWorld;
      void main() {
        vColor = color;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlicker;
      varying vec3 vColor;
      varying vec3 vWorld;
      void main() {
        float scan = 0.72 + 0.28 * sin(vWorld.y * 18.0 - uTime * 3.0);
        float bandY = mod(uTime * 1.6, 16.0) - 8.0;
        float band = exp(-pow((vWorld.y - bandY) * 1.4, 2.0));
        gl_FragColor = vec4(vColor * (scan + band * 0.9) * uFlicker, 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

export function mountHologram(host: HTMLElement, swap: HoloSwap, opts: { motion: boolean }): HoloHandle | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const canvasHost = document.createElement('div');
  canvasHost.className = 'holo-scene';
  host.prepend(canvasHost);

  const W = () => Math.max(canvasHost.clientWidth, 1), H = () => Math.max(canvasHost.clientHeight, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(W(), H());
  renderer.setClearColor('#02060d');
  canvasHost.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.setSize(W(), H());
  labels.domElement.className = 'holo-labels';
  canvasHost.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#02060d', 0.018);
  const camera = new THREE.PerspectiveCamera(40, W() / H(), 0.1, 300);
  const camBase = new THREE.Vector3(1.5, 6.5, 37);
  // narrow screens: pull the camera back so the whole swap still fits
  const fitCamera = () => {
    camBase.z = 37 * Math.max(1, Math.pow(1.45 / camera.aspect, 0.75));
    (scene.fog as THREE.FogExp2).density = 0.018 * 37 / camBase.z;
  };
  fitCamera();
  camera.position.copy(camBase);
  camera.lookAt(1.5, 0.5, 0);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(W() / 2, H() / 2), 0.85, 0.35, 0.12);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const lineMat = holoLineMaterial();
  const disposables: { dispose(): void }[] = [lineMat];
  const segs: number[] = [], cols: number[] = [];
  const cCyan = new THREE.Color(CYAN), cMag = new THREE.Color(MAGENTA), cWhite = new THREE.Color('#e8fbff');
  const seg = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Color, k = 1) => {
    segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
    cols.push(c.r * k, c.g * k, c.b * k, c.r * k, c.g * k, c.b * k);
  };
  const ring = (x: number, r: number, c: THREE.Color, k = 1, n = 32) => {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      seg(new THREE.Vector3(x, Math.cos(a0) * r, Math.sin(a0) * r), new THREE.Vector3(x, Math.cos(a1) * r, Math.sin(a1) * r), c, k);
    }
  };

  // ---- the swap model, centred on the origin
  const LEN = 24, R = 1.1, MAX_H = 6.2;
  const t0 = day(swap.effective), t1 = day(swap.maturity);
  const xOf = (d: string) => ((day(d) - t0) / Math.max(t1 - t0, 1) - 0.5) * LEN;
  // each leg is scaled to its own largest coupon: a monthly floating leg next to
  // a semi-annual fixed leg would otherwise be invisible
  const maxOf = (leg: HoloFlow['leg']) => Math.max(...swap.flows.filter((f) => f.leg === leg).map((f) => f.amount), 1);
  const maxAmt = { FIXED: maxOf('FIXED'), FLOAT: maxOf('FLOAT') };
  const hOf = (f: Pick<HoloFlow, 'leg' | 'amount'>) => 0.35 + (f.amount / maxAmt[f.leg]) * (MAX_H - 0.35);
  const today = day(swap.businessDate);

  // notional tube: rings at each payment date + longitudinal struts
  const dates = [...new Set(swap.flows.map((f) => f.payment_date))].sort();
  ring(-LEN / 2, R, cCyan, 0.55);
  const stride = Math.ceil(dates.length / 20);
  dates.forEach((d, i) => { if (i % stride === 0) ring(xOf(d), R, cCyan, 0.3, 24); });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    seg(new THREE.Vector3(-LEN / 2, Math.cos(a) * R, Math.sin(a) * R), new THREE.Vector3(LEN / 2, Math.cos(a) * R, Math.sin(a) * R), cCyan, 0.35);
  }
  seg(new THREE.Vector3(-LEN / 2 - 1.5, 0, 0), new THREE.Vector3(LEN / 2 + 1.5, 0, 0), cWhite, 0.4);

  // coupons: a thin wireframe prism per payment; settled ones dimmer, projected ones dashed
  // dense legs (e.g. monthly over ten years) get single strands instead of prisms
  const dense = { FIXED: swap.flows.filter((f) => f.leg === 'FIXED').length > 40, FLOAT: swap.flows.filter((f) => f.leg === 'FLOAT').length > 40 };
  const prism = (x: number, up: boolean, h: number, c: THREE.Color, k: number, dashed: boolean, thin: boolean) => {
    const s = up ? 1 : -1, w = 0.16, y0 = s * R, y1 = s * (R + h);
    const corners = thin ? [[0, 0]] : [[-w, -w], [w, -w], [w, w], [-w, w]];
    corners.forEach(([dx, dz], i) => {
      const [nx, nz] = corners[(i + 1) % corners.length];
      if (!thin) seg(new THREE.Vector3(x + dx, y1, dz), new THREE.Vector3(x + nx, y1, nz), c, k * 1.3);
      if (!dashed) seg(new THREE.Vector3(x + dx, y0, dz), new THREE.Vector3(x + dx, y1, dz), c, k);
      else {
        const n = Math.max(2, Math.round(h / 0.35));
        for (let j = 0; j < n; j += 2) seg(new THREE.Vector3(x + dx, y0 + s * (h * j) / n, dz), new THREE.Vector3(x + dx, y0 + s * (h * (j + 1)) / n, dz), c, k);
      }
    });
  };
  const tops: number[] = [], topCols: number[] = [];
  for (const f of swap.flows) {
    const up = f.leg === 'FIXED', c = up ? cCyan : cMag;
    const past = day(f.payment_date) < today;
    const k = past ? 0.35 : f.status === 'PROJECTED' ? 0.75 : 1;
    const h = hOf(f), x = xOf(f.payment_date);
    prism(x, up, h, c, dense[f.leg] ? k * 0.8 : k, f.status === 'PROJECTED', dense[f.leg]);
    tops.push(x, (up ? 1 : -1) * (R + h), 0);
    topCols.push(c.r * k, c.g * k, c.b * k);
  }

  // today ring
  const tx = ((today - t0) / Math.max(t1 - t0, 1) - 0.5) * LEN;
  if (tx > -LEN / 2 && tx < LEN / 2) ring(tx, MAX_H + R + 0.6, cWhite, 0.55, 64);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  disposables.push(geo);
  const model = new THREE.Group();
  model.add(new THREE.LineSegments(geo, lineMat));

  // glowing node at the tip of each coupon
  const dotTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!; const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.Float32BufferAttribute(tops, 3));
  pGeo.setAttribute('color', new THREE.Float32BufferAttribute(topCols, 3));
  const pMat = new THREE.PointsMaterial({ size: 0.55, map: dotTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  model.add(new THREE.Points(pGeo, pMat));
  disposables.push(dotTex, pGeo, pMat);

  // next payment: two pulsing rings
  const pulses: THREE.Mesh[] = [];
  if (swap.nextPayment) {
    const x = xOf(swap.nextPayment);
    [cCyan, cMag].forEach((c, i) => {
      const g = new THREE.TorusGeometry(0.55, 0.035, 8, 48);
      const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const fl = swap.flows.find((f) => f.payment_date === swap.nextPayment && f.leg === (i === 0 ? 'FIXED' : 'FLOAT'));
      if (!fl) return;
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, (i === 0 ? 1 : -1) * (R + hOf(fl)), 0);
      mesh.rotation.x = Math.PI / 2;
      model.add(mesh);
      pulses.push(mesh);
      disposables.push(g, m);
    });
  }

  // labels (DOM, so they stay crisp)
  const label = (html: string, pos: THREE.Vector3, cls: string) => {
    const el = document.createElement('div'); el.className = `holo-lbl ${cls}`; el.innerHTML = html;
    const o = new CSS2DObject(el); o.position.copy(pos); model.add(o);
  };
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  label(esc(swap.fixedLabel), new THREE.Vector3(-LEN / 2 - 0.5, R + MAX_H * 0.55, 0), 'holo-lbl-fixed');
  label(esc(swap.floatLabel), new THREE.Vector3(-LEN / 2 - 0.5, -R - MAX_H * 0.55, 0), 'holo-lbl-float');
  label(esc(swap.effective.slice(0, 7)), new THREE.Vector3(-LEN / 2, -0.2, 1.6), 'holo-lbl-date');
  label(esc(swap.maturity.slice(0, 7)), new THREE.Vector3(LEN / 2, -0.2, 1.6), 'holo-lbl-date');
  if (tx > -LEN / 2 && tx < LEN / 2) label('TODAY', new THREE.Vector3(tx, MAX_H + R + 1.3, 0), 'holo-lbl-today');

  const holo = new THREE.Group(); // float/bob wrapper
  holo.add(model);
  holo.position.y = 1.2;
  scene.add(holo);

  // ---- projector: grid floor with ripple, emitter disc, light cone, rising dust
  const FLOOR_Y = -8.2;
  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vP;
      float grid(vec2 p, float s){ vec2 g = abs(fract(p/s - 0.5) - 0.5) / fwidth(p/s); return 1.0 - min(min(g.x, g.y), 1.0); }
      void main(){
        float d = length(vP);
        float fade = smoothstep(46.0, 6.0, d);
        float g = grid(vP, 2.0) * 0.55 + grid(vP, 10.0) * 0.6;
        float ripple = exp(-pow(d - mod(uTime * 6.0, 48.0), 2.0) * 0.08) * 0.6;
        vec3 col = mix(vec3(0.15, 0.9, 1.0), vec3(1.0, 0.3, 0.85), smoothstep(10.0, 40.0, d));
        gl_FragColor = vec4(col * (g * 0.7 + ripple * (0.25 + g)) * fade * 0.6, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const floorGeo = new THREE.PlaneGeometry(100, 100);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  scene.add(floor);
  disposables.push(floorMat, floorGeo);

  const coneGeo = new THREE.CylinderGeometry(11, 2.2, 15.5, 48, 1, true);
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV; void main(){ vH = uv.y; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying float vH; varying vec3 vN; varying vec3 vV;
      void main(){
        float rim = 1.0 - abs(dot(vN, vV));
        float a = pow(1.0 - vH, 2.0) * 0.045 + rim * 0.03 * (1.0 - vH);
        a *= 0.85 + 0.15 * sin(vH * 60.0 - uTime * 4.0);
        gl_FragColor = vec4(vec3(0.25, 0.9, 1.0) * a, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.position.y = FLOOR_Y + 15.5 / 2;
  scene.add(cone);
  disposables.push(coneGeo, coneMat);

  const emitGeo = new THREE.RingGeometry(1.2, 2.4, 48);
  const emitMat = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const emitter = new THREE.Mesh(emitGeo, emitMat);
  emitter.rotation.x = -Math.PI / 2;
  emitter.position.y = FLOOR_Y + 0.02;
  scene.add(emitter);
  disposables.push(emitGeo, emitMat);

  const DUST = 260;
  const dust = new Float32Array(DUST * 3);
  const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let i = 0; i < DUST; i++) {
    const h = rnd(), r = (2 + h * 13) * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
    dust.set([Math.cos(a) * r, FLOOR_Y + h * 15.5, Math.sin(a) * r], i * 3);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
  const dustMat = new THREE.PointsMaterial({ size: 0.16, map: dotTex, color: '#9ff8ff', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  scene.add(new THREE.Points(dustGeo, dustMat));
  disposables.push(dustGeo, dustMat);

  // ---- interaction: drag to spin, mouse parallax
  let motion = opts.motion;
  let yaw = -0.35, yawVel = 0, dragging = false, lastX = 0;
  const mouse = new THREE.Vector2(), par = new THREE.Vector2();
  const el = renderer.domElement;
  const onMove = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
    if (dragging) { yawVel = (e.clientX - lastX) * 0.006; yaw += yawVel; lastX = e.clientX; }
    if (!motion) requestRender();
  };
  const onDown = (e: PointerEvent) => { dragging = true; lastX = e.clientX; el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'; };
  const onUp = () => { dragging = false; el.style.cursor = 'grab'; };
  el.style.cursor = 'grab';
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('pointerleave', () => mouse.set(0, 0));

  const onResize = () => {
    camera.aspect = W() / H(); camera.updateProjectionMatrix(); fitCamera();
    renderer.setSize(W(), H()); composer.setSize(W(), H()); labels.setSize(W(), H());
    bloom.resolution.set(W() / 2, H() / 2);
    requestRender();
  };
  const ro = new ResizeObserver(onResize);
  ro.observe(canvasHost);

  // ---- render loop: only while visible on screen and the tab is shown
  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); });
  io.observe(canvasHost);
  const onVis = () => kick();
  document.addEventListener('visibilitychange', onVis);

  let raf = 0, t = 0, last = performance.now(), flickerUntil = 0;
  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (motion) {
      t += dt;
      if (!dragging) { yawVel *= 0.94; yaw += 0.09 * dt + yawVel; }
      holo.position.y = 1.2 + Math.sin(t * 0.9) * 0.35;
      if (now > flickerUntil && Math.random() < 0.006) flickerUntil = now + 60 + Math.random() * 120;
      lineMat.uniforms.uFlicker.value = now < flickerUntil ? 0.45 + Math.random() * 0.3 : 0.94 + Math.sin(t * 50) * 0.04;
      pulses.forEach((p, i) => { const s = 1 + ((t * 0.8 + i * 0.5) % 1) * 1.6; p.scale.set(s, s, s); (p.material as THREE.MeshBasicMaterial).opacity = 1 - ((t * 0.8 + i * 0.5) % 1); });
      for (let i = 0; i < DUST; i++) { let y = dust[i * 3 + 1] + dt * (0.4 + (i % 7) * 0.08); if (y > FLOOR_Y + 15.5) y = FLOOR_Y; dust[i * 3 + 1] = y; }
      dustGeo.attributes.position.needsUpdate = true;
      emitter.rotation.z += dt * 0.6;
    } else {
      lineMat.uniforms.uFlicker.value = 1;
      pulses.forEach((p) => { p.scale.set(1.4, 1.4, 1.4); (p.material as THREE.MeshBasicMaterial).opacity = 0.9; });
    }
    lineMat.uniforms.uTime.value = t;
    floorMat.uniforms.uTime.value = t;
    coneMat.uniforms.uTime.value = t;
    model.rotation.y = yaw;
    // parallax: ease the camera toward the pointer
    const k = motion ? 0.06 : 1;
    par.x += (mouse.x * 3.5 - par.x) * k; par.y += (mouse.y * 2.2 - par.y) * k;
    camera.position.set(camBase.x + par.x, camBase.y - par.y, camBase.z);
    camera.lookAt(1.5, 0.5, 0);
    composer.render();
    labels.render(scene, camera);
    if (motion || dragging || Math.abs(yawVel) > 1e-4) kick();
  };
  function kick() { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function requestRender() { kick(); }
  kick();

  return {
    setMotion(on: boolean) { motion = on; kick(); },
    dispose() {
      cancelAnimationFrame(raf); raf = -1;
      ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      disposables.forEach((d) => d.dispose());
      composer.dispose();
      renderer.dispose();
      canvasHost.remove();
    },
  };
}
