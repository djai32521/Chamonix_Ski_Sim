/* 샤모니 스키 시뮬레이터 — Google AI Studio(Gemini API) + Three.js 1인칭 프리라이드
 * 절차적 알프스 지형(값 노이즈 fBm + 라인·모굴·킥커), 간단한 스키 물리, Gemini 코스 설계·AI 코치. */
import * as THREE from "three";

const $ = (s) => document.querySelector(s);
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const MODELS = ["gemini-4-neon", "gemini-4-carbon", "gemini-helium"];
const Q = new URLSearchParams(location.search);
const DEMO = Q.has("demo");
const LS = (k, v) => (v === undefined ? localStorage.getItem("chamonix." + k) : localStorage.setItem("chamonix." + k, v));
const state = { lang: Q.get("lang") || LS("lang") || "ko", key: LS("key") || "", model: LS("model") || "gemini-4-neon", sound: LS("sound") !== "off", run: 0, custom: null };
const T = () => I18N[state.lang];
const t = (k, v = {}) => String(T()[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const x = clamp((v - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2800); }
function pop(msg, bad = false) { const el = $("#pop"); el.textContent = msg; el.className = "pop" + (bad ? " bad" : ""); void el.offsetWidth; el.classList.add("on"); }

/* ---------- Gemini ---------- */
async function gemini(text, schema, temperature = 0.9) {
  if (!state.key) throw new Error(t("needKey"));
  const body = { contents: [{ role: "user", parts: [{ text }] }], generationConfig: { temperature } };
  if (schema) Object.assign(body.generationConfig, { responseMimeType: "application/json", responseSchema: schema });
  const r = await fetch(API + encodeURIComponent(state.model) + ":generateContent", { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": state.key }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  const out = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return schema ? JSON.parse(out) : out;
}
const U = { type: "NUMBER", minimum: 0, maximum: 1 };
const RUN_SCHEMA = { type: "OBJECT", properties: {
  name: { type: "STRING", description: "샤모니 지역 분위기의 코스 이름(실제 지명 OK, 상표 금지)" }, description: { type: "STRING", description: "1~2문장 코스 소개" },
  seed: { type: "INTEGER", minimum: 1, maximum: 99999 }, steepness: U, trees: U, moguls: U, kickers: U, fog: U,
  time: { type: "STRING", enum: ["morning", "noon", "sunset"] }, snow: { type: "STRING", enum: ["powder", "groomed", "crud"] },
  length: { type: "INTEGER", minimum: 1200, maximum: 2600 } },
  required: ["name", "description", "seed", "steepness", "trees", "moguls", "kickers", "fog", "time", "snow", "length"] };
const COACH_SCHEMA = { type: "OBJECT", properties: {
  grade: { type: "STRING", enum: ["S", "A", "B", "C", "D"] }, headline: { type: "STRING" }, praise: { type: "STRING", description: "숫자를 인용한 칭찬 1~2문장" },
  tips: { type: "ARRAY", minItems: 3, maxItems: 3, items: { type: "STRING" } }, line: { type: "STRING", description: "라인 선택에 대한 한 문장 코멘트" } },
  required: ["grade", "headline", "praise", "tips", "line"] };

/* ---------- 노이즈 ---------- */
let SEED = 1;
const hash = (x, z) => { let h = (x * 374761393 + z * 668265263 + SEED * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, z) { const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), w = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1); return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w; }
const fbm = (x, z, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s / 0.9375; };
const n1 = (z) => vnoise(z, 17.3);

/* ---------- 코스(지형) ---------- */
let P = null, prof = null, Z0 = -160, kickers = [], gates = [], treeGrid = new Map(), trees = [];
const lineX = (z) => 70 * Math.sin(z / 260 + SEED) + 26 * Math.sin(z / 97 + SEED * 2);
function baseH(z) { const i = clamp(Math.floor(z - Z0), 0, prof.length - 2), f = z - Z0 - i; return prof[i] + (prof[i + 1] - prof[i]) * clamp(f, 0, 1); }
function kick(x, z) {
  let h = 0;
  for (const k of kickers) { const dz = z - k.z; if (dz < -18 || dz > 6) continue; const ac = Math.abs(x - k.x); if (ac > 11) continue;
    const w = Math.pow(1 - (ac / 11) ** 2, 2); h += w * (dz < 0 ? k.h * ((dz + 18) / 18) ** 2 : k.h * Math.max(0, 1 - dz / 6) ** 2); }
  return h;
}
function height(x, z) {
  const dx = x - lineX(z) * 0.6;
  let h = baseH(z) + (dx / 115) ** 2 * 32 + (fbm(x / 90, z / 90) - 0.5) * 16 + (fbm(x / 22, z / 22, 2) - 0.5) * 2.2;
  const mz = P.moguls * smooth(0.5, 0.66, n1(z / 180 + 7));
  if (mz > 0) h += mz * 0.95 * Math.sin(x * 0.42 + z * 0.08) * Math.sin(z * 0.45);
  return h + kick(x, z);
}
function buildRun(params) {
  P = { ...params, steepness: clamp(+params.steepness || 0.5, 0, 1), trees: clamp(+params.trees || 0, 0, 1), moguls: clamp(+params.moguls || 0, 0, 1), kickers: clamp(+params.kickers || 0, 0, 1), fog: clamp(+params.fog || 0, 0, 1), length: clamp(+params.length || 1800, 1200, 2600) };
  SEED = (params.seed | 0) || 1;
  const L = P.length, s0 = 0.17 + 0.2 * P.steepness;
  prof = new Float32Array(Math.ceil(L + 600 - Z0)); let h = 2400;
  for (let i = 0; i < prof.length; i++) { const z = Z0 + i; let s = s0 * (0.72 + 0.56 * n1(z / 260)); if (z < 0) s *= 0.35; if (z > L) s *= 0.25; prof[i] = h; h -= s; }
  let r = SEED * 7 + 3; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  kickers = []; for (let z = 160; z < L - 120; z += 150 + rnd() * 90) if (rnd() < 0.25 + P.kickers * 0.75) kickers.push({ z, x: lineX(z) * 0.6 + (rnd() - 0.5) * 30, h: 1.6 + P.kickers * 1.6 });
  gates = []; let side = 1; for (let z = 110; z < L - 50; z += 150 + rnd() * 40) { gates.push({ z, x: lineX(z) * 0.6 + side * (8 + rnd() * 14), red: side > 0 }); side = -side; }
  trees = []; treeGrid = new Map();
  const target = Math.round(500 + 1900 * P.trees);
  for (let i = 0; i < target * 5 && trees.length < target; i++) {
    const z = -60 + rnd() * (L + 260), x = (rnd() - 0.5) * 560, cx = lineX(z) * 0.6, d = Math.abs(x - cx);
    let p = (0.12 + 0.88 * smooth(18, 95, d)) * (P.trees > 0.6 ? 1 : 0.4 + P.trees);
    if (fbm(x / 70, z / 70) < 0.42) p *= 0.3;
    if (rnd() > p) continue;
    if (kickers.some((k) => Math.abs(k.z - z) < 30 && Math.abs(k.x - x) < 14)) continue;
    if (gates.some((g) => Math.abs(g.z - z) < 12 && Math.abs(g.x - x) < 10)) continue;
    if (z > L - 30 && z < L + 30 && d < 40) continue;
    const tr = { x, z, s: 0.7 + rnd() * 0.7 }; trees.push(tr);
    const key = Math.floor(x / 10) + "," + Math.floor(z / 10); if (!treeGrid.has(key)) treeGrid.set(key, []); treeGrid.get(key).push(tr);
  }
  buildScene();
}
function treesNear(x, z, r = 1) { const out = []; const cx = Math.floor(x / 10), cz = Math.floor(z / 10); for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const a = treeGrid.get(cx + i + "," + (cz + j)); if (a) out.push(...a); } return out; }

/* ---------- 3D ---------- */
const canvas = $("#cv");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 6000);
scene.add(camera);
const hemi = new THREE.HemisphereLight(0xdfefff, 0x8aa0b8, 1.0); scene.add(hemi);
const sunL = new THREE.DirectionalLight(0xffffff, 1.6); scene.add(sunL);
const TOD = {
  morning: { sky: [0x7fb4ff, 0xe8f2ff], sun: 0xfff2dc, sunDir: [-0.5, 0.45, 0.6], fog: 0xdbe9f8, snow: [0.93, 0.96, 1.0], shade: [0.62, 0.72, 0.9] },
  noon: { sky: [0x3f86e8, 0xd5e9ff], sun: 0xffffff, sunDir: [0.2, 0.9, 0.3], fog: 0xcfe2f6, snow: [0.97, 0.98, 1.0], shade: [0.7, 0.78, 0.9] },
  sunset: { sky: [0x40528f, 0xffb27a], sun: 0xffb070, sunDir: [0.7, 0.18, 0.7], fog: 0xf0c3a8, snow: [1.0, 0.9, 0.84], shade: [0.55, 0.52, 0.72] },
};
const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() } },
  vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: "uniform vec3 top; uniform vec3 bot; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.15,0.0,1.0); gl_FragColor = vec4(mix(bot, top, h), 1.0); }" });
const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 24, 16), skyMat); scene.add(sky);
const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(90, 32), new THREE.MeshBasicMaterial({ color: 0xfff6e0, fog: false, transparent: true, opacity: 0.9 })); scene.add(sunDisc);
let terrain = null, treeMesh = null, trunkMesh = null, deco = new THREE.Group(); scene.add(deco);
const SEGX = 110, SEGZ = 330;
function buildScene() {
  const tod = TOD[P.time] || TOD.morning, L = P.length;
  skyMat.uniforms.top.value.setHex(tod.sky[0]); skyMat.uniforms.bot.value.setHex(tod.sky[1]);
  sunL.color.setHex(tod.sun); const sd = new THREE.Vector3(...tod.sunDir).normalize(); sunL.position.copy(sd);
  scene.fog = new THREE.Fog(tod.fog, 40 + (1 - P.fog) * 180, 300 + (1 - P.fog) * 1300);
  if (terrain) { scene.remove(terrain); terrain.geometry.dispose(); }
  deco.clear();
  // 지형 메시: 라인 주변으로 넓게
  const W = 620, z0 = -140, z1 = L + 420;
  const geo = new THREE.PlaneGeometry(W, z1 - z0, SEGX, SEGZ); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const z = pos.getZ(i) + (z0 + z1) / 2, x = pos.getX(i) + lineX(z) * 0.6; pos.setX(i, x); pos.setZ(i, z); pos.setY(i, height(x, z)); }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, S = tod.snow, D = tod.shade;
  for (let i = 0; i < pos.count; i++) {
    const lit = clamp(nrm.getX(i) * sd.x + nrm.getY(i) * sd.y + nrm.getZ(i) * sd.z, 0, 1), steep = 1 - nrm.getY(i);
    const k = 0.35 + 0.65 * lit, g = (fbm(pos.getX(i) / 8, pos.getZ(i) / 8, 2) - 0.5) * 0.05;
    let r = D[0] + (S[0] - D[0]) * k + g, gg = D[1] + (S[1] - D[1]) * k + g, b = D[2] + (S[2] - D[2]) * k + g;
    if (steep > 0.45) { const rk = smooth(0.45, 0.7, steep); r = r * (1 - rk) + 0.42 * rk; gg = gg * (1 - rk) + 0.4 * rk; b = b * (1 - rk) + 0.42 * rk; }
    col.set([r, gg, b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })); scene.add(terrain);
  // 나무(인스턴스)
  if (treeMesh) { scene.remove(treeMesh, trunkMesh); }
  const cone = new THREE.ConeGeometry(2.3, 8, 7); cone.translate(0, 6, 0);
  const cone2 = new THREE.ConeGeometry(1.7, 5, 7); cone2.translate(0, 9.5, 0);
  const merged = mergeGeos([cone, cone2]);
  treeMesh = new THREE.InstancedMesh(merged, new THREE.MeshLambertMaterial({ color: P.time === "sunset" ? 0x2c4a3c : 0x2f5d46 }), trees.length);
  trunkMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.4, 2.4, 6).translate(0, 1.2, 0), new THREE.MeshLambertMaterial({ color: 0x5a3e2b }), trees.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  trees.forEach((tr, i) => { sc.set(tr.s, tr.s * (0.9 + (i % 5) * 0.06), tr.s); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i); m.compose(new THREE.Vector3(tr.x, height(tr.x, tr.z) - 0.3, tr.z), q, sc); treeMesh.setMatrixAt(i, m); trunkMesh.setMatrixAt(i, m); });
  scene.add(treeMesh, trunkMesh);
  // 눈 덮인 나무 끝
  // 게이트 깃발
  gates.forEach((g) => { for (const s of [-1, 1]) { const px = g.x + s * 6, pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 6), new THREE.MeshLambertMaterial({ color: 0xffffff })); pole.position.set(px, height(px, g.z) + 1.7, g.z); deco.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.4), new THREE.MeshLambertMaterial({ color: g.red ? 0xe53935 : 0x1e63d6, side: THREE.DoubleSide })); flag.position.set(px - s * 1.12, height(px, g.z) + 2.6, g.z); deco.add(flag); } g.done = false; });
  // 킥커 표시(파란 선)
  kickers.forEach((k) => { const lip = new THREE.Mesh(new THREE.BoxGeometry(12, 0.05, 0.4), new THREE.MeshBasicMaterial({ color: 0x4aa3ff })); lip.position.set(k.x, height(k.x, k.z) + 0.05, k.z); deco.add(lip); });
  // 결승 아치
  const fy = height(lineX(L) * 0.6, L), fx = lineX(L) * 0.6;
  for (const s of [-1, 1]) { const tw = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 1.2), new THREE.MeshLambertMaterial({ color: 0xff5a3c })); tw.position.set(fx + s * 16, fy + 4.5, L); deco.add(tw); }
  const bc = document.createElement("canvas"); bc.width = 1024; bc.height = 128; const bx = bc.getContext("2d"); bx.fillStyle = "#ff5a3c"; bx.fillRect(0, 0, 1024, 128); bx.fillStyle = "#fff"; bx.font = "900 78px sans-serif"; bx.textAlign = "center"; bx.textBaseline = "middle"; bx.fillText("CHAMONIX · FINISH", 512, 68);
  const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(33, 4), new THREE.MeshBasicMaterial({ map: bt, side: THREE.DoubleSide })); banner.position.set(fx, fy + 8.5, L); banner.rotation.y = Math.PI; deco.add(banner);
  // 먼 산(몽블랑 산군 실루엣)
  let rr = SEED * 13 + 1; const rnd = () => ((rr = (rr * 16807) % 2147483647) / 2147483647);
  const baseY = baseH(L) - 300;
  for (let i = 0; i < 26; i++) {
    const a = -1.25 + (i / 25) * 2.5, dist = 2200 + rnd() * 1500, hgt = 700 + rnd() * 900 + (i === 9 ? 900 : 0);
    const g = new THREE.ConeGeometry(500 + rnd() * 500, hgt, 7, 4); const p = g.attributes.position, cc = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); if (y < hgt / 2 - 1) { p.setX(k, p.getX(k) * (0.8 + rnd() * 0.4)); p.setZ(k, p.getZ(k) * (0.8 + rnd() * 0.4)); p.setY(k, y + (rnd() - 0.5) * 120); } const snow = smooth(-hgt * 0.1, hgt * 0.25, p.getY(k)); cc.set([0.45 + 0.5 * snow, 0.5 + 0.47 * snow, 0.6 + 0.4 * snow], k * 3); }
    g.setAttribute("color", new THREE.BufferAttribute(cc, 3)); g.computeVertexNormals();
    const mtn = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false })); mtn.position.set(Math.sin(a) * dist, baseY + hgt / 2, L * 0.5 + Math.cos(a) * dist); deco.add(mtn);
  }
  sunDisc.position.copy(sd.clone().multiplyScalar(4200)); sunDisc.lookAt(0, 0, 0);
}
function mergeGeos(gs) { // 간단 병합(인덱스 무시용 비인덱스 변환)
  const arrs = gs.map((g) => g.toNonIndexed()); const n = arrs.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const g of arrs) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); return out;
}
// 스키 끝(1인칭)
const skis = new THREE.Group(); camera.add(skis);
const skiMat = new THREE.MeshLambertMaterial({ color: 0xff5a3c });
for (const s of [-1, 1]) { const ski = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 1.7), skiMat); ski.position.set(s * 0.17, -1.25, -1.35); ski.name = "ski"; const tipM = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.25), skiMat); tipM.position.set(0, 0.05, -0.95); tipM.rotation.x = 0.4; ski.add(tipM); skis.add(ski); }
for (const s of [-1, 1]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.75, 5), new THREE.MeshLambertMaterial({ color: 0x222831 })); pole.position.set(s * 0.62, -0.95, -1.0); pole.rotation.x = -0.7; pole.rotation.z = s * 0.15; skis.add(pole); }
// 눈가루 입자
const SNOWN = 900, snowGeo = new THREE.BufferGeometry(), snowPos = new Float32Array(SNOWN * 3);
for (let i = 0; i < SNOWN; i++) snowPos.set([(Math.random() - 0.5) * 60, Math.random() * 30, (Math.random() - 0.5) * 60], i * 3);
snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
const snowPts = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.85 })); scene.add(snowPts);

/* ---------- 스키어 ---------- */
const K = { left: false, right: false, tuck: false, brake: false, jump: false };
const S = { x: 0, z: 0, y: 0, vy: 0, h: 0, v: 0, ground: true, air: 0, spin: 0, yaw: 0, crash: 0, roll: 0, time: 0, running: false, finished: 0, top: 0, airTotal: 0, gatesHit: 0, gatesMiss: 0, crashes: 0, tricks: 0, score: 0, gi: 0, lastSafeZ: 0, steer: 0, path: [] };
function resetRun() {
  const z = 2; Object.assign(S, { x: lineX(z) * 0.6, z, y: height(lineX(z) * 0.6, z), vy: 0, h: 0, v: 3, ground: true, air: 0, spin: 0, yaw: 0, crash: 0, roll: 0, time: 0, running: true, finished: 0, top: 0, airTotal: 0, gatesHit: 0, gatesMiss: 0, crashes: 0, tricks: 0, score: 0, gi: 0, lastSafeZ: 0, steer: 0, path: [] });
  gates.forEach((g) => (g.done = false));
}
const G9 = 9.81;
const MU = { powder: 0.085, groomed: 0.04, crud: 0.1 };
function crash(msg) {
  if (S.crash > 0) return; S.crash = 1.8; S.crashes++; pop(msg, true); beep([[180, 0.25], [110, 0.4]], "sawtooth", 0.18); shake = 1;
}
function physics(dt) {
  if (S.crash > 0) {
    S.crash -= dt; S.v *= Math.pow(0.15, dt); S.x += Math.sin(S.h) * S.v * dt; S.z += Math.cos(S.h) * S.v * dt; S.y = Math.max(height(S.x, S.z), S.y + S.vy * dt); S.vy -= G9 * dt;
    if (S.crash <= 0) { const z = Math.max(0, S.lastSafeZ); S.z = z; S.x = lineX(z) * 0.6; S.y = height(S.x, S.z); S.v = 4; S.h = 0; S.vy = 0; S.ground = true; S.yaw = 0; S.spin = 0; S.time += 3; }
    return;
  }
  const steer = (K.right ? 1 : 0) - (K.left ? 1 : 0); S.steer += (steer - S.steer) * Math.min(1, dt * 8);
  const dirx = Math.sin(S.h), dirz = Math.cos(S.h);
  if (S.ground) {
    S.h = clamp(S.h - S.steer * (1.7 / (1 + S.v / 22)) * dt, -1.45, 1.45);
    const g0 = height(S.x, S.z), g1 = height(S.x + dirx, S.z + dirz), grad = g1 - g0;
    let a = -G9 * grad / Math.sqrt(1 + grad * grad);
    a -= (MU[P.snow] ?? 0.06) * G9 * (K.brake ? 4.5 : 1) + (K.tuck ? 0.0011 : 0.0032) * S.v * S.v + Math.abs(S.steer) * S.v * 0.16;
    if (S.v < 3 && !K.brake) a += 2.2;
    S.v = clamp(S.v + a * dt, 0, 36);
    if (K.jump) { S.vy = Math.max(S.vy, 0) + 5.2; S.ground = false; S.air = 0; S.spin = 0; K.jump = false; beep([[300, 0.06], [420, 0.08]], "triangle", 0.1); }
  } else if (Math.abs(S.steer) > 0.1) { const r = -S.steer * 6.2 * dt; S.yaw += r; S.spin += r; }
  K.jump = false;
  S.x += Math.sin(S.h) * S.v * dt; S.z += Math.cos(S.h) * S.v * dt;
  // 코스 바깥 벽
  const off = S.x - lineX(S.z) * 0.6; if (Math.abs(off) > 240) S.h += Math.sign(off) * dt * 1.2;
  const gy = height(S.x, S.z);
  if (S.ground) {
    const vyNew = (gy - S.y) / dt;
    if (S.vy > 0.5 && S.vy - vyNew > G9 * dt * 2.2 && S.v > 8) { S.ground = false; S.air = 0; S.spin = 0; S.y += S.vy * dt; }
    else { S.vy = S.vy * 0.5 + vyNew * 0.5; S.y = gy; }
  } else {
    S.vy -= G9 * dt; S.y += S.vy * dt; S.air += dt;
    if (S.y <= gy) {
      const slopeVy = (height(S.x + Math.sin(S.h), S.z + Math.cos(S.h)) - gy) * S.v, impact = S.vy - slopeVy;
      S.y = gy; S.ground = true;
      const ya = ((S.yaw % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      if (S.air > 0.25) beep([[90, 0.12]], "sine", 0.25);
      if (impact < -17) crash(t("hardLand"));
      else if (Math.abs(ya) > 1.2) crash(t("wrongWay"));
      else {
        let pts = 0, msg = "";
        if (S.air > 0.55) { pts += Math.round(S.air * 120); S.airTotal += S.air; msg = t("airPop", { s: S.air.toFixed(1), p: pts }); }
        const deg = Math.abs(S.spin) * 180 / Math.PI;
        if (deg > 300) { const d = Math.round(deg / 180) * 180; pts += d; S.tricks++; msg = t("spinPop", { d, p: pts }); beep([[523, 0.08], [784, 0.08], [1047, 0.18]]); }
        if (pts) { S.score += pts; pop(msg); }
        S.vy = 0;
      }
      S.yaw = 0; S.spin = 0;
    }
  }
  // 나무 충돌
  if (S.y - height(S.x, S.z) < 7) for (const tr of treesNear(S.x, S.z)) { if (Math.hypot(tr.x - S.x, tr.z - S.z) < 1.1 * tr.s + 0.3) { if (S.v > 6) crash(t("crash")); else { S.v = 0; S.x -= Math.sin(S.h) * 0.6; S.z -= Math.cos(S.h) * 0.6; } break; } }
  // 게이트
  const g = gates[S.gi];
  if (g && S.z >= g.z) {
    if (Math.abs(S.x - g.x) < 6.5) { S.gatesHit++; S.score += 150; g.done = true; pop(t("gatePop", { p: 150 })); beep([[880, 0.07], [1320, 0.12]]); }
    else { S.gatesMiss++; pop(t("missPop"), true); }
    S.gi++;
  }
  if (S.ground && S.crash <= 0 && S.v > 2) S.lastSafeZ = Math.max(S.lastSafeZ, S.z - 25);
  S.top = Math.max(S.top, S.v * 3.6);
  if (S.path.length === 0 || S.z - S.path[S.path.length - 1][1] > 6) S.path.push([S.x, S.z]);
  if (S.z >= P.length && !S.finished) finish();
}
function finish() {
  S.finished = 0.001; S.running = false; S.score += Math.round(S.top * 4);
  pop(t("finish")); beep([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.35]]);
  const tk = runToken; setTimeout(() => { if (tk === runToken) showEnd(); }, 2200);
}

/* ---------- 카메라·루프 ---------- */
let shake = 0, runToken = 0, last = performance.now(), auto = null;
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener("resize", resize);
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (P) {
    if (auto && (S.running || S.finished)) autopilot(dt);
    if (S.running) { S.time += dt; const n = Math.max(1, Math.ceil(dt / 0.02)); for (let i = 0; i < n; i++) physics(dt / n); }
    else if (S.finished) { S.finished += dt; S.v *= Math.pow(0.3, dt); S.x += Math.sin(S.h) * S.v * dt; S.z += Math.cos(S.h) * S.v * dt; S.y = height(S.x, S.z); }
    updateCamera(dt, now); hud(); wind();
  }
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
function updateCamera(dt, now) {
  const eye = K.tuck && S.ground ? 1.25 : 1.7;
  shake = Math.max(0, shake - dt * 1.5);
  const sp = S.v / 36, jit = (sp * sp * 0.04 + shake * 0.25) * (S.ground ? 1 : 0.2);
  camera.position.set(S.x + (Math.random() - 0.5) * jit, S.y + eye + (Math.random() - 0.5) * jit, S.z);
  const yaw = S.h + S.yaw;
  const pitch = Math.atan2(height(S.x + Math.sin(S.h) * 6, S.z + Math.cos(S.h) * 6) - height(S.x, S.z), 6) * 0.55 - 0.16;
  S.roll += ((S.crash > 0 ? Math.sin(S.crash * 7) * 1.2 : S.steer * 0.13 * (S.ground ? 1 : 0.3)) - S.roll) * Math.min(1, dt * 6);
  camera.rotation.order = "YXZ"; camera.rotation.set(pitch + (S.crash > 0 ? Math.sin(S.crash * 5) * 0.6 : 0), yaw + Math.PI, S.roll);
  camera.fov = 70 + sp * 26; camera.updateProjectionMatrix();
  skis.children.forEach((c) => { if (c.name === "ski") c.rotation.y = -S.steer * 0.25; });
  skis.position.y = K.tuck && S.ground ? 0.3 : 0; skis.visible = S.crash <= 0;
  // 눈가루: 카메라 주변을 순환
  const p = snowGeo.attributes.position;
  for (let i = 0; i < SNOWN; i++) { let x = p.getX(i), y = p.getY(i) - dt * 1.4, z = p.getZ(i) - dt * S.v * Math.cos(S.h) * 0.0;
    if (y < -2) y += 30; p.setXYZ(i, x, y, z); }
  p.needsUpdate = true; snowPts.position.set(S.x, S.y - 4, S.z);
  sky.position.copy(camera.position);
  $("#vignette").style.boxShadow = `inset 0 0 ${120 + sp * 140}px rgba(10,30,60,${0.05 + sp * 0.3})`;
}
function hud() {
  $("#hSpeed").textContent = Math.round(S.v * 3.6); $("#hTime").textContent = S.time.toFixed(1); $("#hScore").textContent = S.score;
  $("#hGates").textContent = `${S.gatesHit}/${gates.length}`; $("#hAlt").textContent = Math.round(S.y) + t("m");
  $("#hProg").style.width = clamp(S.z / P.length, 0, 1) * 100 + "%";
  const c = $("#mini"), x = c.getContext("2d"), W = c.width, Hh = c.height, sy = Hh / (P.length + 100), sx = W / 260;
  x.clearRect(0, 0, W, Hh); x.strokeStyle = "rgba(255,255,255,.35)"; x.lineWidth = 10; x.beginPath();
  for (let z = 0; z <= P.length; z += 40) { const px = W / 2 + (lineX(z) * 0.6 - S.x) * sx * 0.5, py = z * sy; z ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke();
  gates.forEach((g) => { x.fillStyle = g.done ? "#7CFC9A" : g.red ? "#e53935" : "#4aa3ff"; x.fillRect(W / 2 + (g.x - S.x) * sx * 0.5 - 3, g.z * sy - 2, 6, 4); });
  x.strokeStyle = "#ffd166"; x.lineWidth = 2; x.beginPath(); S.path.forEach(([px, pz], i) => { const a = W / 2 + (px - S.x) * sx * 0.5, b = pz * sy; i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke();
  x.fillStyle = "#fff"; x.beginPath(); x.arc(W / 2, S.z * sy, 4, 0, 7); x.fill();
}

/* ---------- 오토파일럿(데모·녹화용) ---------- */
function autopilot() {
  const A = auto; const look = 26 + S.v * 0.8;
  const g = gates[S.gi]; let tx = g && g.z - S.z < 140 ? g.x : lineX(S.z + look) * 0.6, tz = g && g.z - S.z < 140 ? g.z : S.z + look;
  const kk = A.seekKick && kickers.find((k) => k.z - S.z > 3 && k.z - S.z < 130);
  if (kk) { tx = kk.x; tz = kk.z; }
  let want = Math.atan2(tx - S.x, Math.max(8, tz - S.z));
  for (const tr of treesNear(S.x + Math.sin(S.h) * 18, S.z + Math.cos(S.h) * 18, 2)) {
    const dz = tr.z - S.z, dx = tr.x - (S.x + Math.sin(S.h) * dz); if (dz > 2 && dz < 30 && Math.abs(dx) < 3.2) { want += (dx > 0 ? -1 : 1) * 0.5; break; }
  }
  const err = want - S.h;
  if (S.ground) { K.left = err > 0.06; K.right = err < -0.06; K.tuck = Math.abs(err) < 0.15 && S.v < A.maxV; K.brake = S.v > A.maxV + 4; }
  else if (A.spin && S.air < 1.4 && Math.abs(S.spin) < Math.PI * 2 - 0.25) { K.right = true; K.left = false; }
  else { K.left = K.right = false; }
  if (A.jumps && S.ground && kickers.some((k) => k.z - S.z > 0 && k.z - S.z < 1.2 && Math.abs(k.x - S.x) < 7)) K.jump = true;
}

/* ---------- 사운드 ---------- */
let AC = null, windG = null, windF = null;
function audio() { if (AC || !state.sound) return; try { AC = new (window.AudioContext || window.webkitAudioContext)(); const b = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = AC.createBufferSource(); s.buffer = b; s.loop = true; windF = AC.createBiquadFilter(); windF.type = "lowpass"; windF.frequency.value = 300; windG = AC.createGain(); windG.gain.value = 0; s.connect(windF).connect(windG).connect(AC.destination); s.start(); } catch { /* 오디오 미지원 */ } }
function wind() { if (!windG) return; const sp = S.running ? S.v / 36 : 0; windG.gain.value = state.sound ? 0.02 + sp * 0.14 : 0; windF.frequency.value = 250 + sp * 1600 + Math.abs(S.steer) * 600; }
function beep(notes, type = "triangle", vol = 0.14) {
  if (!state.sound) return;
  try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); let t0 = AC.currentTime;
    for (const [f, d] of notes) { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d); o.connect(g).connect(AC.destination); o.start(t0); o.stop(t0 + d + 0.02); t0 += d * 0.85; }
  } catch { /* 오디오 미지원 */ }
}

/* ---------- 화면 흐름 ---------- */
const runs = () => [...T().presets, ...(state.custom ? [state.custom] : [])];
const curRun = () => runs()[state.run] || runs()[0];
function renderRuns() {
  $("#runList").innerHTML = runs().map((r, i) => `<button data-i="${i}" class="${i === state.run ? "on" : ""} ${i >= 3 ? "ai" : ""}"><b>${i >= 3 ? "✨ " : ""}${esc(r.name)}</b><small>${esc(r.description)}</small><span class="tags"><span>${T().tod[r.time] || ""}</span><span>${T().snow[r.snow] || ""}</span><span>${r.length}m</span><span>🌲${Math.round(r.trees * 10)}</span><span>⛰️${Math.round(r.kickers * 10)}</span></span></button>`).join("");
  $("#runList").querySelectorAll("button").forEach((b) => (b.onclick = () => { state.run = +b.dataset.i; renderRuns(); previewRun(); }));
}
function previewRun() { buildRun(curRun()); resetRun(); S.running = false; S.v = 0; }
function startRun() {
  audio(); runToken++;
  if (!P || P.name !== curRun().name) buildRun(curRun());
  resetRun();
  $("#startScr").hidden = true; $("#endScr").hidden = true; $("#hud").hidden = false; $("#pad").hidden = !matchMedia("(pointer:coarse)").matches && innerWidth > 760;
  $("#hRun").textContent = `${curRun().name} · ${T().tod[P.time]} · ${T().snow[P.snow]}`;
  beep([[392, 0.1], [523, 0.1], [784, 0.2]]);
}
function stats() { return { run: curRun().name, length_m: P.length, time_s: +S.time.toFixed(1), top_kmh: Math.round(S.top), air_s: +S.airTotal.toFixed(1), gates_hit: S.gatesHit, gates_total: gates.length, crashes: S.crashes, tricks: S.tricks, score: S.score }; }
function showEnd() {
  const s = stats(); $("#hud").hidden = true; $("#pad").hidden = true; auto = null; Object.keys(K).forEach((k) => (K[k] = false));
  $("#endTitle").textContent = `${s.time_s}${t("sec")} · ${s.score.toLocaleString()}`;
  $("#endKpis").innerHTML = [[t("kTime"), s.time_s + t("sec")], [t("kTop"), s.top_kmh + " " + t("kmh")], [t("kAir"), s.air_s + t("sec")], [t("kGates"), `${s.gates_hit}/${s.gates_total}`], [t("kCrash"), s.crashes], [t("kTricks"), s.tricks], [t("kScore"), s.score], [t("kLen"), P.length + t("m")]].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("");
  $("#coach").className = "muted"; $("#coach").innerHTML = t("coachEmpty");
  $("#endScr").hidden = false;
  if (DEMO) coach();
}
async function coach() {
  const s = stats(), box = $("#coach"), btn = $("#coachBtn");
  const render = (c) => { box.className = ""; box.innerHTML = `<span class="grade">${esc(c.grade)}</span><b>${esc(c.headline)}</b><br>${esc(c.praise)}<ol>${c.tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ol><i>${esc(c.line)}</i>`; };
  if (DEMO || !state.key) {
    if (!DEMO) { toast(t("needKey")); openKey(); return; }
    const d = T().demoCoach; render({ ...d, praise: d.praise.replace("{top}", s.top_kmh).replace("{gates}", s.gates_hit).replace("{air}", s.air_s) }); return;
  }
  btn.disabled = true; box.className = "muted"; box.textContent = t("coaching");
  try { render(await gemini(`당신은 샤모니의 프리라이드 스키 코치입니다. 아래 1인칭 스키 게임 런 기록(JSON)을 보고 ${t("lang")}로 평가하세요. 등급(S~D), 한 줄 헤드라인, 숫자를 인용한 칭찬, 다음 런에 바로 쓸 구체적 팁 3개(게임 조작: 턱/브레이크/점프/공중 스핀/라인 선택 관점), 라인 선택 코멘트.
코스: ${JSON.stringify({ name: P.name, steepness: P.steepness, trees: P.trees, moguls: P.moguls, kickers: P.kickers, snow: P.snow })}
기록: ${JSON.stringify(s)}`, COACH_SCHEMA, 0.7)); }
  catch (e) { box.textContent = `${t("fail")}: ${e.message}`; }
  btn.disabled = false;
}
async function design() {
  const btn = $("#designBtn"), idea = $("#designIn").value.trim();
  if (DEMO) { state.custom = { ...T().demoDesign }; state.run = 3; renderRuns(); previewRun(); toast(t("designed", { name: state.custom.name })); return; }
  if (!state.key) { toast(t("needKey")); openKey(); return; }
  btn.disabled = true; toast(t("designing"));
  try {
    const r = await gemini(`당신은 프랑스 샤모니 몽블랑 지역의 프리라이드 코스 디자이너입니다. 1인칭 스키 게임용 코스 파라미터를 설계하세요.
요청: "${idea || (state.lang === "ko" ? "오늘의 추천 코스" : "today's recommended run")}"
파라미터(0~1): steepness 경사, trees 나무 밀도(트리런이면 높게), moguls 모굴, kickers 자연 점프대, fog 안개. time: morning/noon/sunset, snow: powder/groomed/crud, length 1200~2600m, seed 아무 정수.
name과 description은 ${t("lang")}로, 실존 리조트 상표 대신 지명·지형 이름을 쓰세요.`, RUN_SCHEMA, 1.0);
    state.custom = r; state.run = 3; renderRuns(); previewRun(); toast(t("designed", { name: r.name }));
  } catch (e) { toast(`${t("fail")}: ${e.message}`); }
  btn.disabled = false;
}

/* ---------- 입력 ---------- */
const KEYMAP = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "tuck", KeyW: "tuck", ArrowDown: "brake", KeyS: "brake", Space: "jump" };
addEventListener("keydown", (e) => { const k = KEYMAP[e.code]; if (!k || e.target.closest?.("input,dialog")) return; e.preventDefault(); if (k === "jump") { if (!e.repeat && S.ground) K.jump = true; } else K[k] = true; });
addEventListener("keyup", (e) => { const k = KEYMAP[e.code]; if (k && k !== "jump") K[k] = false; });
$("#pad").querySelectorAll("button").forEach((b) => {
  const k = b.dataset.k;
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.classList.add("on"); if (k === "jump") { if (S.ground) K.jump = true; } else K[k] = true; });
  const up = () => { b.classList.remove("on"); if (k !== "jump") K[k] = false; };
  b.addEventListener("pointerup", up); b.addEventListener("pointerleave", up); b.addEventListener("pointercancel", up);
});

function applyLang() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $("#langBtn").textContent = state.lang === "ko" ? "EN" : "한국어";
  $("#soundBtn").textContent = state.sound ? "🔊" : "🔇";
  renderRuns();
}
function openKey() { $("#keyIn").value = state.key; const known = MODELS.includes(state.model); $("#modelSel").value = known ? state.model : "custom"; $("#modelIn").hidden = known; $("#modelIn").value = known ? "" : state.model; $("#keyDlg").showModal(); }
$("#modelSel").onchange = () => { $("#modelIn").hidden = $("#modelSel").value !== "custom"; };
$("#keyBtn").onclick = openKey;
$("#keySave").onclick = () => { state.key = $("#keyIn").value.trim(); state.model = $("#modelSel").value === "custom" ? $("#modelIn").value.trim() || "gemini-4-neon" : $("#modelSel").value; LS("key", state.key); LS("model", state.model); toast(t("saved")); };
$("#langBtn").onclick = () => { if (S.running) return; state.lang = state.lang === "ko" ? "en" : "ko"; LS("lang", state.lang); if (state.custom && DEMO) state.custom = { ...T().demoDesign }; applyLang(); };
$("#soundBtn").onclick = () => { state.sound = !state.sound; LS("sound", state.sound ? "on" : "off"); applyLang(); };
$("#designBtn").onclick = design;
$("#startBtn").onclick = startRun;
$("#againBtn").onclick = startRun;
$("#otherBtn").onclick = () => { $("#endScr").hidden = true; $("#startScr").hidden = false; };
$("#coachBtn").onclick = coach;

// 스크린샷·녹화용 훅
window.__ski = { S, K, P: () => P, gates: () => gates, kickers: () => kickers, startRun, showEnd, design, autopilot: (o) => { auto = o ? { maxV: 24, spin: false, jumps: true, ...o } : null; }, sim: (sec, until) => { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) { if (auto) autopilot(); if (!S.running) break; S.time += 1 / 60; physics(1 / 60); if (until && until(S)) break; } updateCamera(0.016, 0); hud(); return S.z; }, setRun: (i) => { state.run = i; renderRuns(); previewRun(); }, height };

resize(); applyLang(); previewRun();
if (DEMO) { $("#demoBadge").hidden = false; toast(t("demoLoaded")); }
requestAnimationFrame(loop);
