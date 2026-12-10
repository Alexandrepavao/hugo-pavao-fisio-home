// Fios em três dimensões: a mesma linguagem dos fios soltos da bola da apresentação HP Performance (gerador determinístico,
// inclinação por fio e ponta que some), agora como fitas longas que se soltam, se trançam e se abrem em três caminhos.
// Tudo é calculado no vértice a partir de `progress` (0 a 1), então rolar para cima desfaz o movimento.
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { StaticFilaments, webglAvailable, type FilamentColors } from "./FilamentsStatic";

const vertex = /* glsl */ `
attribute float aU;
attribute float aSide;
attribute vec4 aSeed;
attribute float aGroup;
uniform float uTime;
uniform float uProgress;
uniform vec2 uSize;      // metade da área visível, em unidades da cena
uniform vec2 uAnchor;    // centro do feixe
uniform float uPixel;    // unidades por pixel no plano z=0
uniform float uVertical; // 1 em telas estreitas: o feixe abre para baixo
varying float vSide;
varying float vU;
varying float vGroup;
varying float vDepth;
varying float vSeed;

const float TAU = 6.28318530718;

vec3 strand(float u) {
  float t = uTime * (0.10 + aSeed.y * 0.06);
  float x = (u - 0.5) * uSize.x * 2.5;

  /* 1. soltos: curvas orgânicas largas, cada fio com seu rumo */
  vec3 loose;
  loose.x = x + sin(u * 3.1 + aSeed.w * TAU + t) * 0.45;
  loose.y = (aSeed.x - 0.5) * uSize.y * 1.15
          + sin(u * (2.4 + aSeed.y * 2.8) + aSeed.z * TAU + t * 1.7) * (0.35 + aSeed.w * 0.9)
          + sin(u * (7.0 + aSeed.z * 5.0) + aSeed.x * TAU - t * 2.1) * 0.16;
  loose.z = sin(u * (2.0 + aSeed.w * 3.0) + aSeed.y * TAU + t) * 1.5 + (aSeed.z - 0.5) * 1.2;

  /* 2. trançados: três cordões que se enrolam */
  float turn = u * TAU * 1.55 + aGroup * TAU / 3.0 + uTime * 0.16;
  float pinch = 0.34 + 0.72 * pow(abs(u - 0.5) * 2.0, 1.7);
  float fray = 0.05 + aSeed.w * aSeed.w * 0.30;
  vec3 braid;
  braid.x = x;
  braid.y = sin(turn) * pinch * 1.05 + (aSeed.x - 0.5) * fray * 2.0 + sin(u * 9.0 + aSeed.z * TAU + t * 3.0) * fray * 0.35;
  braid.z = cos(turn) * pinch + (aSeed.y - 0.5) * fray * 2.0;

  /* 3. abertos: o cordão se desdobra em três caminhos */
  float open = smoothstep(0.30, 0.74, u);
  vec3 split = braid;
  float lane = (1.0 - aGroup) * uSize.y * mix(0.60, 0.46, uVertical);
  split.y = braid.y * (1.0 - open * 0.78) + open * (lane + (aSeed.x - 0.5) * 0.34 + sin(u * 6.0 + aSeed.w * TAU + t * 2.0) * 0.07);
  split.z = braid.z * (1.0 - open * 0.7);

  float gather = smoothstep(0.04, 0.52, uProgress);
  float spread = smoothstep(0.52, 0.94, uProgress);
  vec3 p = mix(mix(loose, braid, gather), split, spread);
  p.xy += uAnchor;
  return p;
}

void main() {
  vec3 p = strand(aU);
  vec3 q = strand(min(1.0, aU + 0.006));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec4 mq = modelViewMatrix * vec4(q, 1.0);
  vec2 dir = normalize(mq.xy - mv.xy + vec2(1e-5, 0.0));
  float tip = smoothstep(0.0, 0.14, aU) * (1.0 - smoothstep(0.86, 1.0, aU));
  float width = (1.0 + aSeed.w * aSeed.w * 4.6) * uPixel * mix(0.25, 1.0, tip);
  mv.xy += vec2(-dir.y, dir.x) * aSide * width;
  vSide = aSide;
  vU = aU;
  vGroup = aGroup;
  vDepth = clamp((p.z + 2.2) / 4.4, 0.0, 1.0);
  vSeed = aSeed.z;
  gl_Position = projectionMatrix * mv;
}
`;

const fragment = /* glsl */ `
uniform vec3 uInk;
uniform vec3 uPaper;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform float uProgress;
uniform float uOpacity;
varying float vSide;
varying float vU;
varying float vGroup;
varying float vDepth;
varying float vSeed;

void main() {
  vec3 own = vGroup < 0.5 ? uColorA : (vGroup < 1.5 ? uColorB : uColorC);
  float tint = max(step(0.72, vSeed) * 0.85, smoothstep(0.34, 0.9, uProgress) * smoothstep(0.12, 0.62, vU));
  vec3 base = mix(uInk, own, tint);
  /* volume de cilindro: borda mais escura, um filete de luz de um lado */
  float body = sqrt(max(0.0, 1.0 - vSide * vSide));
  vec3 color = base * (0.72 + 0.42 * body);
  color += vec3(1.0) * pow(max(0.0, 1.0 - abs(vSide + 0.38) * 1.9), 3.0) * 0.34;
  /* o que está ao fundo se dissolve no papel */
  color = mix(uPaper, color, 0.34 + 0.66 * vDepth);
  float ends = smoothstep(0.0, 0.09, vU) * (1.0 - smoothstep(0.9, 1.0, vU));
  float alpha = ends * (0.30 + 0.62 * vDepth) * smoothstep(1.0, 0.55, abs(vSide)) * uOpacity;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

/** Mesmo gerador determinístico usado na bola: a cena é idêntica a cada carregamento. */
function random(seed: number) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}

function build(count: number, points: number) {
  const next = random(11);
  const u: number[] = [], side: number[] = [], seed: number[] = [], group: number[] = [], index: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = [next(), next(), next(), next()];
    const g = i % 3;
    const base = u.length;
    for (let k = 0; k < points; k++) {
      for (const d of [-1, 1]) { u.push(k / (points - 1)); side.push(d); seed.push(...s); group.push(g); }
      if (k < points - 1) { const a = base + k * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array((u.length) * 3), 3));
  geometry.setAttribute("aU", new THREE.Float32BufferAttribute(u, 1));
  geometry.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1));
  geometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 4));
  geometry.setAttribute("aGroup", new THREE.Float32BufferAttribute(group, 1));
  return geometry;
}


export default function Filaments({ progress, colors, still }: { progress: MutableRefObject<number>; colors: FilamentColors; still: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(() => still || !webglAvailable());

  useEffect(() => {
    if (still || !webglAvailable()) { setFallback(true); return; }
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" }); } catch { setFallback(true); return; }
    setFallback(false);
    const narrow = window.innerWidth < 800;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, narrow ? 1.5 : 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
    camera.position.z = 11;
    const scene = new THREE.Scene();
    const geometry = build(narrow ? 66 : 132, narrow ? 120 : 190);
    const color = (hex: string) => new THREE.Color(hex);
    const uniforms = {
      uTime: { value: 0 }, uProgress: { value: 0 }, uOpacity: { value: 0 },
      uSize: { value: new THREE.Vector2(5, 3) }, uAnchor: { value: new THREE.Vector2() }, uPixel: { value: 0.01 }, uVertical: { value: 0 },
      uInk: { value: color(colors.ink) }, uPaper: { value: color(colors.paper) },
      uColorA: { value: color(colors.care) }, uColorB: { value: color(colors.performance) }, uColorC: { value: color(colors.academy) },
    };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);

    let halfW = 5, halfH = 3, vertical = false;
    const resize = () => {
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
      halfW = halfH * camera.aspect;
      vertical = camera.aspect < 0.9;
      uniforms.uSize.value.set(vertical ? Math.max(halfW, halfH * 0.7) : halfW, halfH);
      uniforms.uPixel.value = (halfH * 2) / h * 0.62;
      uniforms.uVertical.value = vertical ? 1 : 0;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);

    const pointer = { x: 0, y: 0 };
    const move = (e: PointerEvent) => { pointer.x = e.clientX / window.innerWidth - 0.5; pointer.y = e.clientY / window.innerHeight - 0.5; };
    window.addEventListener("pointermove", move, { passive: true });

    let raf = 0, shown = progress.current, last = performance.now(), time = 0, tx = 0, ty = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!visible || document.hidden) return;
      time += dt;
      shown += (progress.current - shown) * Math.min(1, dt * 7);
      tx += (pointer.x - tx) * Math.min(1, dt * 2.5);
      ty += (pointer.y - ty) * Math.min(1, dt * 2.5);
      uniforms.uTime.value = time;
      uniforms.uProgress.value = shown;
      uniforms.uOpacity.value = Math.min(1, uniforms.uOpacity.value + dt * 0.9);
      /* na abertura o feixe fica à direita do texto; ao rolar, vai para o centro */
      const open = Math.min(1, Math.max(0, (shown - 0.05) / 0.5));
      if (vertical) uniforms.uAnchor.value.set(0, -halfH * 0.40 * (1 - open));
      else uniforms.uAnchor.value.set(halfW * 0.24 * (1 - open), halfH * 0.05);
      camera.position.x = tx * 0.5;
      camera.position.y = -ty * 0.35;
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      ro.disconnect();
      io.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [still, colors, progress]);

  return <div ref={host} className="fil" aria-hidden>{fallback && <StaticFilaments colors={colors} />}</div>;
}
