// Rutas del Sur — orquestación del juego.
import * as THREE from 'three';
import { Sky } from '../lib/Sky.js';
import { buildRaster, CITY, CITY_LIST, natural, clamp, lerp, smooth, S, BIOME_INFO, fbm, rand } from './geo.js';
import { buildNetwork, edges, adj, dijkstra, routeKm, STEP, LIMITS } from './network.js';
import { initWorld, updateWorld, world, groundAt, setNight, loadedAround, CHUNK, updateGrass } from './world.js';
import { Truck, headMat, setTruckEnv } from './truck.js';
import { Traffic } from './traffic.js';
import * as G from './game.js';
import { $, input, initInput, pollInput, toast, fade, panel, closePanel, panelOpen, initPanel, hud, setActions, drawMinimap, BigMap, closeMap, setSteerMode, requestTiltPermission, needsTiltPermission, tilt } from './ui.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
function setLoad(p, msg) { $('loadbar').style.width = (p * 100).toFixed(0) + '%'; if (msg) $('loadmsg').textContent = msg; }

let renderer, scene, camera, sun, hemi, sky, physSky, stars, rainSys, headSpot, truck, traffic, bigmap;
let camMode = 0, camYaw = 0, camPitch = 0.12, camSmoothTh = 0, lastDrag = 0;
let running = false, paused = false;
const sim = { route: null, routeSet: null, gpsT: 0, saveT: 0, mmT: 0, lastCity: null, fined: {}, police: {}, tollCd: {}, hitCd: 0, noFuelWarn: false, weather: 'despejado', weatherKey: '', windT: 0, lightsHint: 0, visitedT: 0, horn: false, fpsT: 0, frames: 0 };
let audio = null;
const st = () => G.state;

// ---------------- arranque ----------------
async function boot() {
  setLoad(0.05, 'Generando el relieve de Argentina…'); await frame();
  buildRaster(); setLoad(0.3, 'Trazando más de 28.000 km de rutas reales…'); await frame();
  buildNetwork(); setLoad(0.55, 'Construyendo puentes, ciudades y paradores…'); await frame();
  let saved0 = null; try { saved0 = JSON.parse(localStorage.getItem('rutas_del_sur_v1') || 'null'); } catch (e) { }
  const quality = saved0 && saved0.settings ? saved0.settings.quality : (/iPhone|Android/.test(navigator.userAgent) ? 'medio' : 'alto');
  initRenderer(quality);
  initWorld(scene, quality);
  const saved = G.load();
  setLoad(0.7, 'Listo'); await frame();
  bigmap = new BigMap(onMapCity);
  initPanel();
  initInput({ gear: cycleGear, camera: () => { camMode = (camMode + 1) % 3; camYaw = 0; toast(['Cámara exterior', 'Cámara de cabina', 'Cámara lejana'][camMode], '', 1400); }, lights: toggleLights, map: openMap, menu: openMenu, horn: (on) => { sim.horn = on; }, action: () => { const b = $('action').querySelector('button'); b && b.dispatchEvent(new PointerEvent('pointerdown')); } });
  $('mapClose').onclick = () => { closeMap(); paused = false; };
  $('loading').classList.add('hidden');
  $('menu').classList.remove('hidden');
  $('btnContinue').classList.toggle('hidden', !saved);
  const askTilt = (s) => { if (s && s.settings && s.settings.steer === 'inclinar' && needsTiltPermission()) requestTiltPermission(); };
  $('btnContinue').onclick = () => { const s = G.load(); askTilt(s); startGame(s); };
  $('btnNew').onclick = () => {
    if (!G.hasSave()) return chooseStart();
    panel(`<h2>Nueva partida</h2><p>Ya tenés una partida guardada. Si empezás de nuevo, se pierde.</p><div class="row"><button class="danger" id="newYes">Empezar de cero</button><button id="newNo">Volver</button></div>`);
    $('newYes').onclick = () => { askTilt(G.load()); chooseStart(); };
    $('newNo').onclick = closePanel;
  };
  const labels = { botones: 'Dirección: ◀ ▶ botones', inclinar: 'Dirección: 📱 inclinar el celular', volante: 'Dirección: volante deslizante' };
  sim.steerPref = (saved && saved.settings.steer) || 'botones';
  $('btnSteer').textContent = labels[sim.steerPref];
  $('btnSteer').onclick = () => {
    const order = ['botones', 'inclinar', 'volante'];
    sim.steerPref = order[(order.indexOf(sim.steerPref) + 1) % 3];
    if (sim.steerPref === 'inclinar') requestTiltPermission();
    $('btnSteer').textContent = labels[sim.steerPref];
  };
  $('btnHelp').onclick = () => showHelp();
  $('btnSettings').onclick = () => { G.setState(G.state || saved || G.newState()); showSettings(true); };
  window.addEventListener('resize', onResize);
  checkRotate();
  window.addEventListener('orientationchange', () => setTimeout(checkRotate, 300));
  $('rotOk').onclick = () => { $('rotate').classList.add('hidden'); sim.rotOk = true; };
}

function initRenderer(quality) {
  renderer = new THREE.WebGLRenderer({ antialias: quality !== 'bajo', powerPreference: 'high-performance' });
  const dpr = Math.min(window.devicePixelRatio || 1, quality === 'alto' ? 2 : quality === 'medio' ? 1.5 : 1);
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = quality !== 'bajo';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = quality === 'bajo' ? 1.05 : 0.62;
  $('view').appendChild(renderer.domElement);
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xbcd8ee, 250, quality === 'bajo' ? 2200 : 3300);
  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 9000);
  hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5a5238, 1.1); scene.add(hemi);
  sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.castShadow = quality !== 'bajo';
  const sm = quality === 'alto' ? 4096 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 500;
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.4;
  scene.add(sun); scene.add(sun.target);
  // cielo
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, transparent: true,
    uniforms: { top: { value: new THREE.Color(0x3f7fd6) }, hor: { value: new THREE.Color(0xbcd8ee) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(0xfff3c4) }, uTime: { value: 0 }, uCloud: { value: 0.45 }, uCloudCol: { value: new THREE.Color(0xffffff) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; uniform float uTime; uniform float uCloud; uniform vec3 uCloudCol; varying vec3 vP;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }
      float fb(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += vn(p) * a; p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vP);
        float s = max(dot(d, normalize(sunDir)), 0.0);
        if (d.y <= 0.01) discard;
        vec2 uv = d.xz / (d.y + 0.08) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
        float n = fb(uv);
        float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.3, n);
        float dens = smoothstep(0.3, 0.95, fb(uv * 1.7 + 3.0));
        vec3 cc = uCloudCol * (0.62 + 0.38 * dens) + sunCol * pow(s, 5.0) * 0.6 * (1.0 - dens);
        float a = cov * smoothstep(0.01, 0.2, d.y) * 0.96;
        // horizonte brumoso
        gl_FragColor = vec4(cc, a);
      }`,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(7600, 24, 12), skyMat); sky.renderOrder = -9; scene.add(sky);
  physSky = new Sky(); physSky.scale.setScalar(8000); physSky.renderOrder = -10; physSky.material.fog = false; scene.add(physSky);
  const su = physSky.material.uniforms; su.turbidity.value = 3; su.rayleigh.value = 1.2; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.82;
  const sp = new Float32Array(1500 * 3); const r = rand(3);
  for (let i = 0; i < 1500; i++) { const u = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - u * u); sp.set([Math.cos(a) * q * 7000, Math.abs(u) * 7000, Math.sin(a) * q * 7000], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  scene.add(stars);
  // lluvia / nieve
  const rp = new Float32Array(1800 * 3); for (let i = 0; i < 1800; i++) rp.set([(r() - 0.5) * 80, r() * 40, (r() - 0.5) * 80], i * 3);
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  rainSys = new THREE.Points(rg, new THREE.PointsMaterial({ color: 0xaabbcc, size: 0.12, transparent: true, opacity: 0.7, depthWrite: false }));
  rainSys.visible = false; rainSys.frustumCulled = false; scene.add(rainSys);
  headSpot = new THREE.SpotLight(0xfff2d0, 0, 160, 0.55, 0.5, 1.2);
  scene.add(headSpot); scene.add(headSpot.target);
}
// mapa de entorno (reflejos del cielo) para el camión, regenerado cada tanto
let pmrem = null, envScene = null, envSky = null, envRT = null;
function updateEnv() {
  if (!pmrem) { pmrem = new THREE.PMREMGenerator(renderer); envScene = new THREE.Scene(); envSky = new THREE.Mesh(physSky.geometry, physSky.material); envSky.scale.setScalar(90); envScene.add(envSky);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a4636 })); ground.position.y = -8; envScene.add(ground); envScene.userData.ground = ground; }
  envScene.userData.ground.material.color.copy(scene.fog.color).multiplyScalar(0.45);
  const rt = pmrem.fromScene(envScene, 0.02);
  setTruckEnv(rt.texture);
  if (st().settings.quality !== 'bajo') { scene.environment = rt.texture; }
  if (envRT) envRT.dispose(); envRT = rt;
}
function onResize() { if (!renderer) return; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); checkRotate(); if (!$('mapScreen').classList.contains('hidden')) { bigmap.resize(); bigmap.draw(); } }
function checkRotate() { const portrait = innerHeight > innerWidth * 1.1 && /iPhone|Android|iPad/.test(navigator.userAgent); $('rotate').classList.toggle('hidden', !portrait || sim.rotOk); }

// ---------------- audio ----------------
class Audio {
  constructor(vol) {
    const A = window.AudioContext || window.webkitAudioContext; this.ctx = new A();
    const c = this.ctx; this.master = c.createGain(); this.master.gain.value = vol; this.master.connect(c.destination);
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o2 = c.createOscillator(); this.o2.type = 'square';
    this.f = c.createBiquadFilter(); this.f.type = 'lowpass'; this.f.frequency.value = 420; this.f.Q.value = 3;
    this.eg = c.createGain(); this.eg.gain.value = 0.08;
    const g2 = c.createGain(); g2.gain.value = 0.5;
    this.o1.connect(this.f); this.o2.connect(g2); g2.connect(this.f); this.f.connect(this.eg); this.eg.connect(this.master);
    this.o1.start(); this.o2.start();
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.n = c.createBufferSource(); this.n.buffer = nb; this.n.loop = true;
    this.nf = c.createBiquadFilter(); this.nf.type = 'bandpass'; this.nf.frequency.value = 600; this.nf.Q.value = 0.6;
    this.ng = c.createGain(); this.ng.gain.value = 0; this.n.connect(this.nf); this.nf.connect(this.ng); this.ng.connect(this.master); this.n.start();
    this.h1 = c.createOscillator(); this.h1.type = 'square'; this.h1.frequency.value = 311; this.h2 = c.createOscillator(); this.h2.type = 'square'; this.h2.frequency.value = 370;
    this.hg = c.createGain(); this.hg.gain.value = 0; const hf = c.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1600;
    this.h1.connect(hf); this.h2.connect(hf); hf.connect(this.hg); this.hg.connect(this.master); this.h1.start(); this.h2.start();
  }
  update(rpm, thr, kmh, surf, horn, rain) {
    const t = this.ctx.currentTime;
    const f = rpm / 60 * 3;
    this.o1.frequency.setTargetAtTime(f, t, 0.05); this.o2.frequency.setTargetAtTime(f / 2, t, 0.05);
    this.f.frequency.setTargetAtTime(300 + thr * 600 + rpm * 0.15, t, 0.08);
    this.eg.gain.setTargetAtTime(0.05 + thr * 0.07, t, 0.1);
    const road = kmh / 100 * (surf === 'ripio' ? 0.22 : surf === 'tierra' ? 0.25 : 0.09) + (rain ? 0.05 : 0);
    this.ng.gain.setTargetAtTime(road, t, 0.2); this.nf.frequency.setTargetAtTime(surf === 'ripio' ? 900 : 500, t, 0.2);
    this.hg.gain.setTargetAtTime(horn ? 0.18 : 0, t, 0.02);
  }
  thump(p) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = 70; g.gain.value = Math.min(0.6, p * 0.05); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.4); o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + 0.4); }
  ding() { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.value = 0.12; g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.6); o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + 0.6); }
}
function ensureAudio() {
  try { if (!audio) audio = new Audio(st().settings.sound); if (audio.ctx.state === 'suspended') audio.ctx.resume(); } catch (e) { audio = null; }
}

// ---------------- partida ----------------
async function startGame(s, startId) {
  ensureAudio();
  G.setState(s || G.newState(startId));
  const S0 = st();
  if (sim.steerPref) S0.settings.steer = sim.steerPref;
  $('menu').classList.add('hidden');
  $('loading').classList.remove('hidden'); setLoad(0.75, 'Preparando el camión…'); await frame();
  if (truck) { scene.remove(truck.mesh); truck.detach(); }
  truck = new Truck(G.truckModel(), S0.color);
  scene.add(truck.mesh);
  truck.place(S0.x, S0.z, S0.th);
  if (S0.job) { const m = truck.attach(S0.job.trailer, S0.job.company, S0.job.cargo, S0.job.mass); scene.add(m); }
  truck.lights = !!S0.lightsOn;
  if (traffic) traffic.clear();
  traffic = new Traffic(scene, S0.settings.quality === 'bajo' ? 8 : S0.settings.quality === 'alto' ? 18 : 12);
  tilt.sens = S0.settings.sens || 1;
  setSteerMode(S0.settings.steer);
  await preload(truck.x, truck.z, 'Cargando paisaje…');
  $('loading').classList.add('hidden');
  $('hud').classList.remove('hidden');
  camSmoothTh = truck.th; sim.snapCam = true;
  if (!S0.tips.start) {
    S0.tips.start = true;
    const sc = CITY[S0.start || 'ushuaia'];
    const extra = sc.id === 'ushuaia' ? ', el fin del mundo' : sc.id === 'laquiaca' ? ', en la frontera norte' : ' (' + sc.prov + ')';
    setTimeout(() => toast(`🇦🇷 Bienvenido a <b>${sc.name}</b>${extra}. Estás en el <b>Centro de Cargas</b>: tocá <b>Ver cargas</b> para tomar tu primer flete.`, 'big', 9000), 600);
    setTimeout(() => toast('Recordá: en ruta las <b>luces bajas son obligatorias</b> 💡', '', 7000), 9000);
  }
  sim.gpsT = 0;
  if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); }
}
async function preload(x, z, msg) {
  $('loading').classList.remove('hidden');
  let n = 0;
  for (;;) {
    const pend = updateWorld(x, z, 40);
    setLoad(0.75 + 0.25 * clamp(1 - pend / 25, 0, 1), msg);
    if (pend === 0 && !world.farJob) break;
    await frame(); if (++n > 400) break;
  }
  $('loading').classList.add('hidden');
}
async function teleport(x, z, th, msg) {
  fade(true); await new Promise(r => setTimeout(r, 650));
  truck.place(x, z, th); camSmoothTh = th; sim.snapCam = true;
  traffic.clear();
  await preload(x, z, msg || 'Viajando…');
  truck.place(x, z, th);
  fade(false);
}

// ---------------- elegir ciudad de salida ----------------
const START_PICKS = ['ushuaia', 'riogallegos', 'elcalafate', 'comodoro', 'bariloche', 'neuquen', 'bahiablanca', 'mardelplata', 'caba', 'rosario', 'cordoba', 'mendoza', 'sanjuan', 'tucuman', 'salta', 'jujuy', 'laquiaca', 'corrientes', 'posadas', 'iguazu'];
function chooseStart() {
  const cities = CITY_LIST.filter(c => c.type === 'c').sort((a, b) => a.prov.localeCompare(b.prov) || b.pop - a.pop);
  const item = (c) => `<button class="item startc" data-c="${c.id}" style="width:100%;text-align:left"><div><div class="t">${c.name}</div><div class="d">${c.prov} · ${c.elev.toLocaleString('es-AR')} m · ${c.pop >= 1000 ? (c.pop / 1000).toFixed(1) + ' M' : Math.round(c.pop) + ' mil'} hab.</div></div></button>`;
  panel(`<h2>¿Desde dónde arrancás?</h2>
    <p>Elegí la ciudad donde empieza tu camión. Desde ahí tomás tu primer flete.</p>
    <h3>Sugeridas</h3><div class="row">${START_PICKS.map(id => `<button class="startc" data-c="${id}">${CITY[id].name.replace(/\s*\(.*\)/, '').replace('San Carlos de ', '').replace('San Salvador de ', '').replace('San Miguel de ', '')}</button>`).join('')}</div>
    <h3>Buscar</h3><input id="startSearch" placeholder="Escribí una ciudad o provincia…" autocomplete="off" style="width:100%;padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.25);background:rgba(255,255,255,0.08);color:inherit;font:inherit;font-size:16px">
    <div class="list" id="startList" style="margin-top:8px"></div>
    <div class="row"><button id="startRandom">🎲 Una ciudad al azar</button></div>`);
  const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const render = () => {
    const q = norm($('startSearch').value.trim());
    const list = q ? cities.filter(c => norm(c.name + ' ' + c.prov).includes(q)).slice(0, 40) : [];
    $('startList').innerHTML = list.map(item).join('') || (q ? '<p>No encontré esa ciudad.</p>' : '');
    bind();
  };
  const bind = () => document.querySelectorAll('.startc').forEach(b => b.onclick = () => { closePanel(); startGame(null, b.dataset.c); });
  $('startSearch').addEventListener('input', render);
  $('startSearch').addEventListener('pointerdown', (e) => e.stopPropagation());
  $('startRandom').onclick = () => { const c = cities[(Math.random() * cities.length) | 0]; closePanel(); startGame(null, c.id); };
  bind();
}

// ---------------- controles del juego ----------------
function cycleGear() { truck.gear = truck.gear === 'D' ? 'R' : truck.gear === 'R' ? 'N' : 'D'; toast('Marcha: ' + ({ D: 'Directa (automática)', R: 'Reversa', N: 'Punto muerto' })[truck.gear], '', 1200); }
function toggleLights() { truck.lights = !truck.lights; st().lightsOn = truck.lights; }

// ---------------- GPS ----------------
function gpsTarget() {
  const s = st();
  if (s.job) { const c = CITY[s.job.to]; return { id: c.id, x: c.depot.x, z: c.depot.z, label: c.name }; }
  if (s.gps && CITY[s.gps]) { const c = CITY[s.gps]; return { id: c.id, x: c.x, z: c.z, label: c.name }; }
  return null;
}
function computeRoute() {
  const T = gpsTarget(); if (!T) { sim.route = null; sim.routeSet = null; return; }
  const g = groundAt(truck.x, truck.z, {});
  let from;
  if (g.edge && g.roadD < 40) {
    const E = g.edge, s = (g.i - 1 + g.t) * STEP;
    from = [{ id: E.a, cost: s }, { id: E.b, cost: E.len - s }];
    sim.onEdge = { E, s };
  } else { const c = natural(truck.x, truck.z, {}).city; from = [{ id: c.id, cost: 0 }]; sim.onEdge = null; }
  const r = dijkstra(from, T.id);
  sim.route = r; sim.routeSet = r ? new Set(r.edges) : null;
  if (sim.onEdge && r && r.edges.length === 0 && r.path.length === 1) sim.routeSet = new Set([sim.onEdge.E]);
  if (sim.onEdge && r) sim.routeSet.add(sim.onEdge.E);
}
function gpsText() {
  const T = gpsTarget(); if (!T || !sim.route) return T ? { main: 'Sin ruta a ' + T.label, sub: '' } : null;
  const r = sim.route;
  const dT = Math.hypot(T.x - truck.x, T.z - truck.z);
  const total = (r.cost === undefined ? 0 : 0) + routeKm(r) + (sim.onEdge ? (r.path[0] === sim.onEdge.E.a ? sim.onEdge.s : sim.onEdge.E.len - sim.onEdge.s) / S : 0);
  const city = natural(truck.x, truck.z, {});
  if (dT < 260 && city.city.id === T.id) return { main: '📍 ' + T.label + (st().job ? ' · Centro de Cargas' : ''), sub: (dT < 15 ? 'Llegaste' : Math.round(dT) + ' m · seguí el marcador amarillo') };
  let main, sub = '';
  if (sim.onEdge) {
    const E = sim.onEdge.E, nextId = r.path[0];
    const dn = (nextId === E.a ? sim.onEdge.s : E.len - sim.onEdge.s) / S;
    // ¿vamos al revés?
    const fwdToB = Math.cos(truck.th) * (E.pts[Math.min(E.pts.length - 1, Math.round(sim.onEdge.s / STEP) + 2)][0] - E.pts[Math.max(0, Math.round(sim.onEdge.s / STEP) - 2)][0]) + Math.sin(truck.th) * (E.pts[Math.min(E.pts.length - 1, Math.round(sim.onEdge.s / STEP) + 2)][1] - E.pts[Math.max(0, Math.round(sim.onEdge.s / STEP) - 2)][1]);
    const goingB = fwdToB > 0;
    const wrong = (nextId === E.b) !== goingB && Math.abs(truck.v) > 1;
    main = (wrong ? '↩ Pegá la vuelta · ' : '') + CITY[nextId].name.replace(/\s*\(.*\)/, '') + ' · ' + dn.toFixed(dn < 10 ? 1 : 0) + ' km';
    if (r.edges.length) { const e2 = r.edges[0]; sub = 'Luego ' + (e2.type === 'balsa' ? 'balsa' : e2.route) + ' → ' + CITY[r.path[1]].name.replace(/\s*\(.*\)/, ''); }
    else sub = 'Destino final';
  } else if (r.edges.length) {
    const e2 = r.edges[0];
    main = 'Tomá la ' + (e2.type === 'balsa' ? 'balsa' : e2.route) + ' → ' + CITY[r.path[1]].name.replace(/\s*\(.*\)/, '');
  } else main = T.label;
  sub += (sub ? ' · ' : '') + 'Total ' + Math.round(total) + ' km';
  return { main, sub };
}

// ---------------- acciones contextuales ----------------
function contextActions() {
  const s = st(); const acts = [];
  const kmh = Math.abs(truck.v) * 3.6;
  if (kmh > 4) return acts;
  const c = natural(truck.x, truck.z, {}).city;
  const near = (p, d) => p && Math.hypot(p.x - truck.x, p.z - truck.z) < d;
  if (c.depot && near(c.depot, 13)) {
    if (s.job && s.job.to === c.id) acts.push({ label: '📦 Entregar carga', fn: deliver });
    else acts.push({ label: s.job ? '📋 Centro de Cargas' : '📋 Ver cargas', fn: () => depotPanel(c) });
  }
  if (near(c.fuel, 13)) acts.push({ label: '⛽ Estación de servicio', fn: () => stationPanel(c, c.fuel) });
  for (const p of world.pois) if (p.kind === 'parador' && near(p, 14)) acts.push({ label: '⛽ ' + p.name, fn: () => stationPanel(null, p) });
  if (c.type === 'p' && Math.hypot(c.x - truck.x, c.z - truck.z) < 35) acts.push({ label: '⛴️ Tomar la balsa', fn: () => ferry(c) });
  if (s.fuel <= 0.5 || s.damage >= 100) acts.push({ label: '🚨 Pedir auxilio', fn: tow });
  return acts;
}

function depotPanel(c) {
  const s = st();
  let h = `<h2>📋 Centro de Cargas · ${c.name}</h2><p>${c.prov} · Ciudades visitadas: ${s.visited.length}/${CITY_LIST.filter(x => x.type === 'c').length}</p>`;
  if (s.job) {
    const j = s.job;
    h += `<h3>Viaje en curso</h3><div class="item"><div><div class="t">${j.cargoName} → ${CITY[j.to].name}</div><div class="d">${j.company} · ${j.km} km · entrega ${G.clock(j.due).str}</div></div><div class="pay">${G.money(j.pay)}</div></div>
    <div class="row"><button class="danger" id="abandon">Cancelar viaje (multa 30%)</button></div>`;
  } else {
    const jobs = G.jobsAt(c.id);
    h += `<h3>Cargas disponibles</h3><div class="list">` + jobs.map((j, i) => `<div class="item"><div><div class="t">${j.cargoName} · ${j.mass} t</div><div class="d">${j.company} → <b>${CITY[j.to].name}</b> (${CITY[j.to].prov})<br>${j.km} km · plazo ${G.dur(j.deadline)} · ${({ caja: 'Furgón', frigo: 'Refrigerado', tanque: 'Cisterna', granel: 'Tolva', jaula: 'Jaula', plataforma: 'Plataforma' })[j.trailer]}${j.fragile > 0.6 ? ' · ⚠️ frágil' : ''}</div></div><div><div class="pay">${G.money(j.pay)}</div><button class="primary" data-j="${i}" style="margin-top:6px">Aceptar</button></div></div>`).join('') + '</div>';
    sim.jobs = jobs;
  }
  h += `<div class="row">${c.pop >= 250 ? '<button id="dealer">🚚 Concesionaria</button>' : ''}<button id="paint">🎨 Pintura (${G.money(450000)})</button></div>`;
  panel(h);
  document.querySelectorAll('[data-j]').forEach(b => b.onclick = () => {
    const j = sim.jobs[+b.dataset.j];
    G.acceptJob(j);
    const m = truck.attach(j.trailer, j.company, j.cargo, j.mass); scene.add(m);
    closePanel(); sim.gpsT = 0;
    toast(`✅ Cargaste <b>${j.cargoName}</b>. Destino: <b>${CITY[j.to].name}</b> (${j.km} km). Seguí el GPS violeta.`, 'ok', 6000);
    G.save();
  });
  const ab = $('abandon'); if (ab) ab.onclick = () => { const f = G.abandonJob(); truck.detach(); closePanel(); toast('Viaje cancelado. Multa: ' + G.money(f), 'bad'); G.save(); };
  const dl = $('dealer'); if (dl) dl.onclick = () => dealerPanel(c);
  $('paint').onclick = () => paintPanel();
}
function paintPanel() {
  const P = [0xd2342a, 0x1f5fbf, 0x222222, 0xe0a21a, 0xf2f2f2, 0x2f8f4a, 0x6aa8e8, 0x8a2be2, 0xff7f11, 0x7a1c1c, 0x9aa3ab];
  panel(`<h2>🎨 Pintura</h2><p>Elegí el color de la cabina (${G.money(450000)}).</p><div class="row">` + P.map(c => `<button class="swatch ${st().color === c ? 'sel' : ''}" data-c="${c}" style="background:#${c.toString(16).padStart(6, '0')}"></button>`).join('') + '</div>');
  document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const s = st(); if (s.money < 450000) return toast('No te alcanza la plata', 'bad'); s.money -= 450000; s.color = +b.dataset.c; truck.setColor(s.color); closePanel(); toast('¡Quedó impecable!', 'ok'); G.save(); });
}
function dealerPanel(c) {
  const s = st(); const cur = G.truckModel();
  const trade = Math.round((cur.price || 6000000) * 0.6);
  panel(`<h2>🚚 Concesionaria · ${c.name}</h2><p>Tu camión: <b>${cur.name}</b> · Te lo tomamos en ${G.money(trade)}</p><div class="list">` + G.TRUCKS.map(t => `<div class="item"><div><div class="t">${t.name}</div><div class="d">${t.power} kW (${Math.round(t.power * 1.36)} CV) · ${Math.round(t.top * 3.6)} km/h · tanque ${t.fuelTank} L · ${(t.cons * 100).toFixed(0)} L/100 km</div></div><div><div class="pay">${t.price ? G.money(t.price) : 'Usado'}</div>${t.id === s.truckId ? '<div class="d">Es el tuyo</div>' : t.price ? `<button class="primary" data-t="${t.id}" style="margin-top:6px">Comprar</button>` : ''}</div></div>`).join('') + '</div>');
  document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
    const t = G.TRUCKS.find(x => x.id === b.dataset.t); const cost = t.price - trade;
    if (s.money < cost) return toast(`Te faltan ${G.money(cost - s.money)}. Podés pedir un préstamo en el banco (menú ☰).`, 'bad', 5000);
    s.money -= cost; s.truckId = t.id; s.color = t.color; s.damage = 0;
    const job = s.job; scene.remove(truck.mesh); const old = truck;
    truck = new Truck(t, s.color); truck.place(old.x, old.z, old.th); truck.lights = old.lights; scene.add(truck.mesh);
    if (old.trailerMesh) { truck.trailerMesh = old.trailerMesh; truck.cargoMass = old.cargoMass; truck.phi = old.phi; }
    s.fuel = Math.min(s.fuel, t.fuelTank);
    closePanel(); toast(`🎉 ¡Felicitaciones por tu <b>${t.name}</b>!`, 'ok', 6000); G.save();
  });
}
function stationPanel(c, p) {
  const s = st(); const m = G.truckModel();
  const price = G.fuelPrice(c || natural(p.x, p.z, {}).city);
  const need = Math.max(0, m.fuelTank - s.fuel);
  const rc = G.repairCost(s.damage);
  panel(`<h2>⛽ ${p.name || (c && c.type === 'c' ? 'Estación de servicio · ' + c.name : 'Combustible')}</h2>
    <p>Gasoil: <b>${G.money(price)}/L</b> · Tanque: ${s.fuel.toFixed(0)} / ${m.fuelTank} L</p>
    <div class="row"><button class="primary" id="fill">Llenar (${G.money(need * price)})</button><button id="f100">+100 L (${G.money(Math.min(100, need) * price)})</button></div>
    <h3>Taller</h3><p>Daño del camión: ${s.damage.toFixed(0)}%</p><div class="row"><button id="rep" ${s.damage < 1 ? 'disabled' : ''}>Reparar (${G.money(rc)})</button></div>
    <h3>Descanso</h3><p>Llevás <b>${s.awake.toFixed(1)} h</b> despierto. Manejar cansado es peligroso y te pueden multar en los controles.</p>
    <div class="row"><button id="sleep">Dormir 8 h en la cabina</button><button id="nap">Siesta 2 h</button><button id="mate">🧉 Mate y facturas (${G.money(6500)})</button></div>`);
  const buy = (L) => { L = Math.min(L, m.fuelTank - s.fuel); const cost = L * price; if (L <= 0) return toast('El tanque ya está lleno'); if (s.money < cost) return toast('No te alcanza la plata', 'bad'); s.money -= cost; s.fuel += L; sim.noFuelWarn = false; toast(`Cargaste ${L.toFixed(0)} L por ${G.money(cost)}`, 'ok'); stationPanel(c, p); G.save(); };
  $('fill').onclick = () => buy(need); $('f100').onclick = () => buy(100);
  $('rep').onclick = () => { if (s.money < rc) return toast('No te alcanza la plata', 'bad'); s.money -= rc; s.damage = 0; toast('Camión reparado', 'ok'); stationPanel(c, p); G.save(); };
  const sleep = async (h) => { closePanel(); fade(true); await new Promise(r => setTimeout(r, 900)); s.time += h * 60; s.awake = h >= 6 ? 0 : Math.max(0, s.awake - h * 2.5); fade(false); toast(h >= 6 ? '😴 Dormiste 8 horas. ¡Como nuevo!' : '😌 Siesta reparadora', 'ok'); G.save(); };
  $('sleep').onclick = () => sleep(8); $('nap').onclick = () => sleep(2);
  $('mate').onclick = () => { if (s.money < 6500) return; s.money -= 6500; s.awake = Math.max(0, s.awake - 1.2); s.time += 20; toast('🧉 Un mate y a seguir. (−1 h de cansancio)', 'ok'); closePanel(); };
}
async function ferry(c) {
  const s = st(); const o = adj[c.id].find(a => a.e.type === 'balsa'); if (!o) return;
  const cost = 95000;
  if (s.money < cost) return toast('El cruce sale ' + G.money(cost), 'bad');
  s.money -= cost; s.time += 50; s.tips.ferry = true;
  const d = CITY[o.to];
  const exit = adj[d.id].find(a => a.e.type !== 'balsa');
  let th = 0; if (exit) { const E = exit.e; const k = Math.min(E.pts.length - 1, 10); const p = E.a === d.id ? E.pts[k] : E.pts[E.pts.length - 1 - k]; th = Math.atan2(p[1] - d.z, p[0] - d.x); }
  toast('⛴️ Cruzando el Estrecho de Magallanes por la Primera Angostura…', '', 4000);
  await teleport(d.x + Math.cos(th) * 6, d.z + Math.sin(th) * 6, th, 'Cruzando el Estrecho de Magallanes…');
  toast('Llegaste a ' + d.name, 'ok');
}
async function tow(reason) {
  const s = st();
  const c = natural(truck.x, truck.z, {}).city;
  s.money -= G.TOW_COST; s.time += 150; if (s.fuel < 40) s.fuel = 40;
  toast(`🚨 ${reason || 'Auxilio mecánico'}: te remolcaron a ${c.name}. Costo ${G.money(G.TOW_COST)}`, 'bad', 6000);
  await teleport(c.fuel.x - Math.cos(c.fuel.ang) * 8, c.fuel.z - Math.sin(c.fuel.ang) * 8, c.fuel.ang + Math.PI, 'Remolcando…');
  G.save();
}
async function deliver() {
  const s = st(); const j = s.job;
  if (truck.trailerMesh) { scene.remove(truck.trailerMesh); }
  truck.detach();
  const r = G.finishJob();
  if (audio) audio.ding();
  panel(`<h2>📦 Carga entregada</h2><p><b>${r.j.cargoName}</b> de ${CITY[r.j.from].name} a ${CITY[r.j.to].name} para <b>${r.j.destCompany}</b>.</p>
    <div class="kv">${r.lines.map(([k, v]) => `<div>${k}</div><div class="${v < 0 ? 'neg' : 'pos'}">${G.money(v)}</div>`).join('')}<div class="tot">Total</div><div class="tot">${G.money(r.total)}</div></div>
    <div class="row"><button class="primary" id="more">Ver cargas acá</button></div>`);
  $('more').onclick = () => depotPanel(CITY[r.j.to]);
  checkAchievements(); G.save();
}

// ---------------- menú ----------------
function openMenu() {
  if (!running) return;
  const s = st();
  panel(`<h2>☰ Menú</h2><div class="list">
    <button id="mMap">🗺️ Mapa de Argentina</button>
    <button id="mBank">🏦 Banco (deuda ${G.money(s.debt)})</button>
    <button id="mStats">🏆 Estadísticas y logros</button>
    <button id="mSet">⚙️ Ajustes</button>
    <button id="mHelp">❓ Cómo jugar</button>
    <button id="mTow">🚨 Pedir auxilio mecánico (${G.money(G.TOW_COST)})</button>
    <button id="mSave">💾 Guardar y volver al menú</button></div>`);
  $('mMap').onclick = () => { closePanel(); openMap(); };
  $('mBank').onclick = bankPanel; $('mStats').onclick = statsPanel; $('mSet').onclick = () => showSettings(false); $('mHelp').onclick = showHelp;
  $('mTow').onclick = () => { closePanel(); tow(); };
  $('mSave').onclick = () => { saveNow(); closePanel(); running = false; $('hud').classList.add('hidden'); $('menu').classList.remove('hidden'); $('btnContinue').classList.remove('hidden'); };
}
function bankPanel() {
  const s = st();
  panel(`<h2>🏦 Banco de la Ruta</h2><p>Plata: <b>${G.money(s.money)}</b> · Deuda: <b>${G.money(s.debt)}</b> · Interés 0,4% diario (máximo ${G.money(300000000)})</p>
    <div class="row"><button class="primary" id="l50">Pedir ${G.money(50000000)}</button><button id="p10">Devolver ${G.money(10000000)}</button><button id="pall">Cancelar toda la deuda</button></div>`);
  $('l50').onclick = () => { if (s.debt + 50e6 > 300e6) return toast('Llegaste al máximo de crédito', 'bad'); s.debt += 50e6; s.money += 50e6; bankPanel(); G.save(); };
  $('p10').onclick = () => { const a = Math.min(10e6, s.debt); if (s.money < a) return toast('No te alcanza', 'bad'); s.money -= a; s.debt -= a; bankPanel(); G.save(); };
  $('pall').onclick = () => { if (s.money < s.debt) return toast('No te alcanza', 'bad'); s.money -= s.debt; s.debt = 0; bankPanel(); G.save(); };
}
const ACH = [
  ['primer', '🥇 Primer flete', s => s.stats.jobs >= 1], ['diez', '🔟 10 fletes', s => s.stats.jobs >= 10], ['cincuenta', '🏅 50 fletes', s => s.stats.jobs >= 50],
  ['mil', '🛣️ 1.000 km recorridos', s => s.stats.km >= 1000], ['diezmil', '🌎 10.000 km recorridos', s => s.stats.km >= 10000],
  ['quiaca', '🏔️ Llegaste a La Quiaca', s => s.visited.includes('laquiaca')], ['punta', '🧭 De Ushuaia a La Quiaca', s => s.visited.includes('laquiaca') && s.visited.includes('ushuaia')],
  ['cristo', '⛪ Cristo Redentor (Las Cuevas)', s => s.visited.includes('lascuevas')], ['jama', '🌄 Paso de Jama', s => s.visited.includes('pasojama')],
  ['estrecho', '⛴️ Cruzaste el Estrecho de Magallanes', s => !!s.tips.ferry], ['acay', '🪨 San Antonio de los Cobres', s => s.visited.includes('sanantonio')],
  ['iguazu', '💦 Puerto Iguazú', s => s.visited.includes('iguazu')], ['chalten', '🏔️ El Chaltén', s => s.visited.includes('elchalten')],
  ['cincuentaciud', '🏙️ 50 ciudades visitadas', s => s.visited.length >= 50], ['todas', '🇦🇷 Todas las ciudades', s => s.visited.length >= CITY_LIST.length],
  ['camion', '🚛 Camión nuevo', s => s.truckId !== 'halcon'],
];
function checkAchievements() {
  const s = st(); s.ach = s.ach || [];
  for (const [id, name, f] of ACH) if (!s.ach.includes(id) && f(s)) { s.ach.push(id); toast('🏆 Logro: <b>' + name + '</b>', 'big', 5000); if (audio) audio.ding(); }
}
function statsPanel() {
  const s = st(); s.ach = s.ach || [];
  panel(`<h2>🏆 Estadísticas</h2><div class="kv"><div>Kilómetros</div><div>${Math.round(s.stats.km).toLocaleString('es-AR')} km</div><div>Fletes entregados</div><div>${s.stats.jobs}</div><div>Ganancias</div><div>${G.money(s.stats.earned)}</div><div>Multas</div><div>${s.stats.fines}</div><div>Entregas tarde</div><div>${s.stats.late}</div><div>Ciudades visitadas</div><div>${s.visited.length} / ${CITY_LIST.length}</div><div>Rutas en el mapa</div><div>${edges.length} tramos · ${Math.round(edges.reduce((a, e) => a + e.realKm, 0)).toLocaleString('es-AR')} km</div></div>
  <h3>Logros</h3><div class="list">${ACH.map(([id, n]) => `<div class="item"><div class="t">${s.ach.includes(id) ? n : '🔒 ' + n.replace(/^\S+\s/, '')}</div></div>`).join('')}</div>`);
}
function showSettings(fromMenu) {
  const s = G.state;
  const seg = (name, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button data-${name}="${v}" class="${cur === v ? 'sel' : ''}">${l}</button>`).join('')}</div>`;
  panel(`<h2>⚙️ Ajustes</h2>
  <h3>Dirección</h3>${seg('steer', [['botones', '◀ ▶ Botones'], ['volante', 'Volante deslizante'], ['inclinar', 'Inclinar celular']], s.settings.steer)}
  ${s.settings.steer === 'inclinar' ? `<p>Sostené el celular como un volante y giralo. Tocá 🎯 para centrarlo cuando quieras.</p><h3>Sensibilidad del volante</h3>${seg('sens', [['0.7', 'Suave'], ['1', 'Normal'], ['1.4', 'Rápida']], String(s.settings.sens))}` : ''}
  <h3>Calidad gráfica</h3>${seg('q', [['bajo', 'Baja'], ['medio', 'Media (iPhone 11)'], ['alto', 'Alta']], s.settings.quality)}<p>La calidad se aplica al reiniciar la página.</p>
  <h3>Volumen</h3>${seg('vol', [['0', 'Mudo'], ['0.4', 'Bajo'], ['0.8', 'Normal'], ['1.2', 'Alto']], String(s.settings.sound))}
  <h3>Partida</h3><div class="row"><button class="danger" id="wipe">Borrar partida guardada</button></div>`);
  document.querySelectorAll('[data-steer]').forEach(b => b.onclick = () => { if (b.dataset.steer === 'inclinar') requestTiltPermission(); s.settings.steer = b.dataset.steer; setSteerMode(s.settings.steer); G.save(); showSettings(fromMenu); });
  document.querySelectorAll('[data-sens]').forEach(b => b.onclick = () => { s.settings.sens = +b.dataset.sens; tilt.sens = s.settings.sens; G.save(); showSettings(fromMenu); });
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { s.settings.quality = b.dataset.q; G.save(); showSettings(fromMenu); });
  document.querySelectorAll('[data-vol]').forEach(b => b.onclick = () => { s.settings.sound = +b.dataset.vol; if (audio) audio.master.gain.value = s.settings.sound; G.save(); showSettings(fromMenu); });
  $('wipe').onclick = () => { $('wipe').outerHTML = '<button class="danger" id="wipe2">Tocá de nuevo para confirmar el borrado</button>'; $('wipe2').onclick = () => { G.wipe(); location.reload(); }; };
}
function showHelp() {
  panel(`<h2>❓ Cómo jugar</h2>
  <p><b>Objetivo:</b> llevar cargas entre ciudades reales de Argentina, cobrar los fletes, comprar mejores camiones y recorrer el país de <b>Ushuaia a La Quiaca</b>.</p>
  <h3>Manejo</h3><p>• <b>ACELERAR</b> y <b>FRENO</b> a la derecha. Doblá con los botones ◀ ▶ (o cambiá a volante deslizante o a inclinar el celular en Ajustes).<br>• <b>D</b> cambia entre Directa, Reversa y Punto muerto. <b>P</b> es el freno de mano.<br>• 🎥 cambia de cámara (exterior, cabina, lejana). Arrastrá el dedo sobre la pantalla para mirar alrededor.<br>• En compu: flechas/WASD, espacio frena, C cámara, L luces, M mapa, R marcha, E acción.</p>
  <h3>Trabajo</h3><p>• En cada ciudad hay un <b>Centro de Cargas</b> (cuadrado amarillo en el minimapa). Pará encima del círculo amarillo y tocá <b>Ver cargas</b>.<br>• Seguí la <b>línea violeta</b> del GPS hasta el Centro de Cargas de destino y tocá <b>Entregar carga</b>.<br>• Entregar a tiempo da un bonus; tarde o con la carga dañada, te descuentan.</p>
  <h3>En la ruta</h3><p>• <b>Combustible:</b> estaciones en cada ciudad (punto celeste) y paradores en los tramos largos. En Tierra del Fuego el gasoil es más barato.<br>• <b>Cansancio:</b> después de 11 h manejando tenés que dormir. En los controles policiales te pueden multar.<br>• <b>Velocidad:</b> 60 km/h en ciudad, 90 en ruta, 60 en ripio, 120 en autopista. Hay radares en las ciudades.<br>• <b>Luces bajas obligatorias</b> en ruta, de día y de noche.<br>• En la <b>Puna</b> el motor pierde potencia por la altura; en <b>Patagonia</b> sopla viento de costado; con lluvia frená antes.<br>• Para cruzar a Tierra del Fuego se toma la <b>balsa</b> en Punta Delgada / Bahía Azul (Estrecho de Magallanes), pasando por Chile.</p>
  <h3>Mapa</h3><p>Tocá 🗺️, mové con el dedo y pellizcá para hacer zoom. Tocá una ciudad para marcarla en el GPS.</p>`);
}

// ---------------- mapa ----------------
function openMap() {
  paused = true;
  const s = st(); s.visited.forEach(id => CITY[id] && (CITY[id].visited = true));
  computeRoute();
  bigmap.open(truck, sim.route, gpsTarget());
}
function onMapCity(c) {
  const s = st();
  const r = dijkstra([{ id: natural(truck.x, truck.z, {}).city.id, cost: 0 }], c.id);
  const km = r ? Math.round(routeKm(r)) : null;
  const info = $('mapInfo'); info.classList.remove('hidden');
  const type = { c: 'Ciudad', j: 'Paraje / cruce', f: 'Paso fronterizo', p: 'Puerto de balsa' }[c.type];
  info.innerHTML = `<div class="t">${c.name}</div><div class="d">${c.prov} · ${type} · ${c.elev.toLocaleString('es-AR')} m s.n.m.${c.pop >= 1 ? ' · ' + (c.pop >= 1000 ? (c.pop / 1000).toFixed(1) + ' M hab.' : Math.round(c.pop) + ' mil hab.') : ''}<br>${km !== null ? 'A ' + km.toLocaleString('es-AR') + ' km por ruta' : ''}${s.visited.includes(c.id) ? ' · ✔ visitada' : ''}</div>
    <div class="row" style="justify-content:center">${s.job ? '<span class="d">Con carga, el GPS va al destino del flete</span>' : `<button class="primary" id="setGps">Marcar en el GPS</button>`}${s.gps ? '<button id="clrGps">Borrar GPS</button>' : ''}</div>`;
  const sg = $('setGps'); if (sg) sg.onclick = () => { s.gps = c.id; computeRoute(); bigmap.route = sim.route; bigmap.dest = gpsTarget(); bigmap.draw(); toast('GPS: ' + c.name, 'ok'); };
  const cg = $('clrGps'); if (cg) cg.onclick = () => { s.gps = null; computeRoute(); bigmap.route = null; bigmap.dest = null; bigmap.draw(); info.classList.add('hidden'); };
}

// ---------------- clima y día/noche ----------------
const tmpC = new THREE.Color(), tmpC2 = new THREE.Color();
const SKY = { dayTop: new THREE.Color(0x3a78d0), dayHor: new THREE.Color(0xb6cde3), setHor: new THREE.Color(0xf0a063), nightTop: new THREE.Color(0x040814), nightHor: new THREE.Color(0x0e1628), rainTop: new THREE.Color(0x58626e), rainHor: new THREE.Color(0x9aa3ab) };
function updateWeather(info) {
  const s = st();
  const blk = Math.floor(s.time / 360);
  const key = blk + ':' + Math.floor(info.lat / 3) + ':' + Math.floor(info.lon / 3);
  if (key !== sim.weatherKey) {
    sim.weatherKey = key;
    const r = rand(blk * 9973 + Math.floor(info.lat / 3) * 31 + Math.floor(info.lon / 3) * 7)();
    const wetReg = ['litoral', 'selva', 'pampa', 'yungas', 'chaco', 'andino', 'fuego_bosque'].includes(info.biome);
    const cold = info.lat < -50 || (info.biome === 'andino' && info.elev > 900) || info.elev > 3800;
    let w = 'despejado';
    if (r < (wetReg ? 0.22 : 0.08)) w = cold ? 'nieve' : 'lluvia';
    else if (r < 0.45) w = 'nublado';
    if (w !== sim.weather) { sim.weather = w; if (w === 'lluvia') toast('🌧️ Empieza a llover: la ruta está resbaladiza', '', 4000); if (w === 'nieve') toast('❄️ Nieva: manejá con cuidado', '', 4000); }
  }
}
function updateSky(info) {
  const s = st();
  const hour = (s.time % 1440) / 60;
  const phi = (hour - 6) / 12 * Math.PI;
  const sy = Math.sin(phi);
  const night = 1 - smooth(-0.14, 0.1, sy);
  const dusk = 1 - smooth(0.0, 0.35, Math.abs(sy));
  const rainy = sim.weather === 'lluvia' || sim.weather === 'nieve' ? 1 : sim.weather === 'nublado' ? 0.45 : 0;
  const dir = new THREE.Vector3(Math.cos(phi), Math.max(0.05, sy * 0.9), -Math.sin(phi) * 0.8 - 0.3).normalize();
  const moon = night > 0.5;
  if (moon) dir.set(-Math.cos(phi), Math.max(0.2, -sy * 0.8), 0.3 - Math.sin(phi) * -0.6).normalize();
  sun.position.copy(truck.mesh.position).addScaledVector(dir, 200);
  sun.target.position.copy(truck.mesh.position);
  const lowQ = st().settings.quality === 'bajo';
  const K = lowQ ? 1 : 1.75;
  sun.intensity = (moon ? 0.25 : (2.8 * (1 - night) * (1 - rainy * 0.65))) * K;
  const pu = physSky.material.uniforms;
  pu.sunPosition.value.set(Math.cos(phi), sy, -Math.sin(phi) * 0.8 - 0.3);
  pu.turbidity.value = 2.5 + rainy * 14; pu.rayleigh.value = 1.1 + dusk * 1.6 + rainy * 1.5; pu.mieCoefficient.value = 0.004 + rainy * 0.02;
  sun.color.setHSL(0.1, 0.6 * dusk + 0.1, 0.92 - dusk * 0.15);
  if (moon) sun.color.set(0x9fb6ff);
  hemi.intensity = lowQ ? 0.18 + 1.0 * (1 - night) * (1 - rainy * 0.3) : 0.08 + 0.35 * (1 - night);
  tmpC.copy(SKY.dayTop).lerp(SKY.rainTop, rainy).lerp(SKY.nightTop, night);
  tmpC2.copy(SKY.dayHor).lerp(SKY.setHor, dusk * (1 - night) * (1 - rainy)).lerp(SKY.rainHor, rainy * (1 - night)).lerp(SKY.nightHor, night);

  sky.material.uniforms.sunDir.value.copy(dir);
  sky.material.uniforms.sunCol.value.set(moon ? 0x8899bb : 0xfff0c0).multiplyScalar(moon ? 0.6 : (1 - rainy));
  const U = sky.material.uniforms;
  U.uTime.value = world.time.value;
  U.uCloud.value = lerp(U.uCloud.value, sim.weather === 'despejado' ? 0.28 : sim.weather === 'nublado' ? 0.62 : 0.85, 0.01);
  U.uCloudCol.value.setRGB(1, 0.98, 0.95).lerp(tmpC.set(0x8a929c), rainy * 0.8).lerp(tmpC.set(0xf4a070), dusk * (1 - night) * 0.6).multiplyScalar(1 - night * 0.88);
  scene.fog.color.copy(tmpC2);
  const fogFar = (st().settings.quality === 'bajo' ? 2200 : 3300) * (1 - rainy * 0.55);
  scene.fog.far = lerp(scene.fog.far, fogFar, 0.02); scene.fog.near = 120 + (1 - rainy) * 180;
  stars.material.opacity = night * (1 - rainy);
  sky.position.copy(camera.position); stars.position.copy(camera.position); physSky.position.copy(camera.position);
  world.sea.position.x = Math.round(camera.position.x / 100) * 100; world.sea.position.z = Math.round(camera.position.z / 100) * 100;
  setNight(night);
  sim.night = night;
  // lluvia
  const wet = sim.weather === 'lluvia' || sim.weather === 'nieve';
  rainSys.visible = wet;
  if (wet) {
    const snow = sim.weather === 'nieve';
    rainSys.material.size = snow ? 0.28 : 0.1; rainSys.material.color.set(snow ? 0xffffff : 0xaabbcc);
    const pos = rainSys.geometry.attributes.position; const a = pos.array;
    const fall = (snow ? 4 : 28) * sim.dt;
    for (let i = 0; i < a.length; i += 3) { a[i + 1] -= fall; if (snow) a[i] += Math.sin(a[i + 1] + i) * 0.02; if (a[i + 1] < -5) a[i + 1] += 40; }
    pos.needsUpdate = true; rainSys.position.set(camera.position.x, camera.position.y - 10, camera.position.z);
  }
  // asfalto mojado: más reflejo del cielo
  const wr = wet && sim.weather === 'lluvia' ? 0.28 : 0.82;
  for (const k of ['asfalto', 'autopista', 'street']) { const m = world.mats[k]; if (m && m.roughness !== undefined) m.roughness = lerp(m.roughness, wr, 0.01); }
  // luces del camión
  headMat.color.set(truck.lights ? 0xffffff : 0x888877);
  headSpot.intensity = (truck.lights ? 60 + night * 900 : 0) * (st().settings.quality === 'bajo' ? 1 : 1.6);
  const f = new THREE.Vector3(Math.cos(truck.th), 0, Math.sin(truck.th));
  headSpot.position.copy(truck.mesh.position).addScaledVector(f, 6).add(new THREE.Vector3(0, 1.4, 0));
  headSpot.target.position.copy(truck.mesh.position).addScaledVector(f, 40);
  return { night, wet };
}

// ---------------- cámara ----------------
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
function updateCamera(dt) {
  document.body.classList.toggle('cab', camMode === 1);
  const s = st();
  if (input.camDX || input.camDY) { camYaw -= input.camDX * 0.006; camPitch = clamp(camPitch + input.camDY * 0.004, -0.4, 0.9); input.camDX = input.camDY = 0; lastDrag = performance.now(); }
  if (!input.camActive && performance.now() - lastDrag > 2500) { camYaw *= Math.exp(-dt * 2); if (camMode !== 1) camPitch = lerp(camPitch, 0.12, 1 - Math.exp(-dt * 1.5)); else camPitch = lerp(camPitch, 0, 1 - Math.exp(-dt * 1.5)); }
  const d = Math.atan2(Math.sin(truck.th - camSmoothTh), Math.cos(truck.th - camSmoothTh));
  camSmoothTh += d * (1 - Math.exp(-dt * (truck.v < -0.5 ? 1 : 2.6)));
  if (camMode === 1) {
    camera.near = 0.08; camera.fov = 72; camera.updateProjectionMatrix();
    const eye = truck.mesh.userData ? truck.mesh.children && truck.mesh.userData : null;
    truck.mesh.updateMatrixWorld();
    tmpV.copy(truck.mesh.userData.cabEye || new THREE.Vector3(4.6, 3, -0.55));
    truck.mesh.localToWorld(tmpV);
    camera.position.copy(tmpV);
    tmpQ.setFromEuler(new THREE.Euler(camPitch * 0.6 - 0.21, -Math.PI / 2 + camYaw - truck.delta * 0.35, 0, 'YXZ'));
    camera.quaternion.copy(truck.mesh.quaternion).multiply(tmpQ);
    return;
  }
  camera.near = 0.3; camera.fov = 60; camera.updateProjectionMatrix();
  const far = camMode === 2;
  const dist = (truck.trailerMesh ? 21 : 13) * (far ? 1.9 : 1);
  const yaw = camSmoothTh + camYaw;
  const h = (far ? 12 : 5.5) + camPitch * dist * 0.6;
  tmpV.set(truck.x - Math.cos(yaw) * dist, truck.y + h, truck.z - Math.sin(yaw) * dist);
  const gy = groundAt(tmpV.x, tmpV.z, {}).h + 1.2;
  if (tmpV.y < gy) tmpV.y = gy;
  if (sim.snapCam) { camera.position.copy(tmpV); sim.snapCam = false; } else camera.position.lerp(tmpV, 1 - Math.exp(-dt * 10));
  tmpV2.set(truck.x + Math.cos(truck.th) * 3, truck.y + 2.6, truck.z + Math.sin(truck.th) * 3);
  camera.lookAt(tmpV2);
}

// ---------------- bucle principal ----------------
let last = 0;
function loop(t) {
  if (!running) return;
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  sim.dt = dt;
  const s = st();
  const blocked = paused || panelOpen() || !$('mapScreen').classList.contains('hidden') || $('fade').classList.contains('on');
  pollInput(dt);
  const info = natural(truck.x, truck.z, {});
  if (!blocked) step(dt, info);
  else { truck.v *= Math.exp(-dt * 3); }
  if (!loadedAround(truck.x, truck.z)) { truck.v *= 0.9; }
  updateWorld(truck.x, truck.z, 6);
  updateGrass(camera.position.x, camera.position.z);
  updateWeather(info);
  updateSky(info);
  updateCamera(dt);
  if (audio) audio.update(truck.rpm, input.throttle, Math.abs(truck.v) * 3.6, truck.surface, sim.horn, sim.weather === 'lluvia');
  world.time.value += dt;
  sim.envT = (sim.envT || 0) - dt;
  if (sim.envT <= 0) { sim.envT = 8; updateEnv(); }
  renderer.render(scene, camera);
}

function step(dt, info) {
  const s = st();
  const m = G.truckModel();
  const env = { wet: sim.weather === 'lluvia' || sim.weather === 'nieve', noFuel: s.fuel <= 0, cars: traffic.cars, altitudeLoss: 1 - clamp((info.elev - 2200) / 2800, 0, 0.28) };
  // viento patagónico
  sim.windT += dt;
  if (info.lat < -40 && (info.biome === 'estepa' || info.biome === 'fuego_estepa')) env.wind = fbm(sim.windT * 0.08, 3, 2, 99) * 1.6;
  truck.update(dt, input, env);
  traffic.update(dt, truck, sim.night);
  // eventos
  sim.hitCd -= dt;
  for (const e of truck.events) {
    if (e.type === 'hit') {
      const dmg = Math.min(25, e.power * 0.35);
      if (dmg > 0.3) {
        s.damage = Math.min(100, s.damage + dmg);
        if (s.job) s.job.cargoDmg = Math.min(100, s.job.cargoDmg + dmg * (0.5 + s.job.fragile * 1.5));
        if (sim.hitCd <= 0) { toast(`💥 Golpe contra ${e.what} (daño ${s.damage.toFixed(0)}%)`, 'bad', 2500); sim.hitCd = 2; if (audio) audio.thump(e.power); }
      }
    } else if (e.type === 'water' && !sim.towing) { sim.towing = true; s.damage = Math.min(100, s.damage + 30); tow('¡Caíste al agua!').then(() => sim.towing = false); }
  }
  truck.events.length = 0;
  // combustible, tiempo, cansancio
  s.fuel = Math.max(0, s.fuel - truck.fuelUse);
  if (s.fuel <= 0 && !sim.noFuelWarn) { sim.noFuelWarn = true; toast('⛽ ¡Te quedaste sin combustible! Pedí auxilio desde el menú o en el botón de acción.', 'bad', 7000); }
  else if (s.fuel < m.fuelTank * 0.12 && !sim.lowFuel) { sim.lowFuel = true; toast('⛽ Queda poco combustible. Buscá una estación.', 'bad', 5000); }
  if (s.fuel > m.fuelTank * 0.2) sim.lowFuel = false;
  const gm = dt * G.TIME_SCALE / 60;
  s.time += gm;
  s.awake += gm / 60;
  if (s.awake > 11 && !sim.tiredWarn) { sim.tiredWarn = true; toast('😴 Estás cansado. Pará a dormir en una estación o parador.', 'bad', 6000); }
  if (s.awake < 10) sim.tiredWarn = false;
  if (s.awake > 16 && Math.random() < dt * 0.05) { input.steer += (Math.random() - 0.5) * 0.8; }
  s.stats.km += Math.abs(truck.v) * dt / S;
  for (const msg of G.dailyTick()) toast(msg, '', 4000);
  if (s.damage >= 100 && !sim.broken) { sim.broken = true; toast('🔧 El camión quedó fuera de servicio. Pedí auxilio.', 'bad', 7000); env.noFuel = true; }
  if (s.damage < 100) sim.broken = false;
  if (sim.broken) truck.v *= 0.95;
  // ciudades visitadas, radares, controles
  const c = info.city, inCity = info.cityD < c.r * 1.25;
  const kmh = Math.abs(truck.v) * 3.6;
  if (inCity && Math.hypot(c.x - truck.x, c.z - truck.z) < c.r * 0.9 && !s.visited.includes(c.id)) {
    s.visited.push(c.id); c.visited = true;
    toast(`📍 Nueva ciudad: <b>${c.name}</b> (${c.prov}) · ${s.visited.length}/${CITY_LIST.length}`, 'ok', 4500);
    checkAchievements();
  }
  const g = truck.ground;
  const urban = inCity && c.type === 'c';
  const limit = urban ? 60 : g.edge ? LIMITS[g.edge.type] : 60;
  sim.limit = limit;
  if (urban && c.pop >= 20 && kmh > limit + 12 && !sim.fined[c.id]) {
    sim.fined[c.id] = s.time; s.money -= G.FINE_SPEED; s.stats.fines++;
    toast(`📸 Radar en ${c.name}: ${Math.round(kmh)} km/h en zona de ${limit}. Multa ${G.money(G.FINE_SPEED)}`, 'bad', 6000);
  }
  for (const k in sim.fined) if (s.time - sim.fined[k] > 240) delete sim.fined[k];
  if (inCity && c !== sim.lastCity) {
    sim.lastCity = c;
    const day = Math.floor(s.time / 1440);
    if (c.type === 'c' && c.pop >= 60 && sim.police[c.id] !== day && rand(day * 131 + c.id.length * 17 + (c.x | 0))() < 0.3) {
      sim.police[c.id] = day;
      const issues = [];
      if (!truck.lights) issues.push(['luces bajas apagadas', G.FINE_LIGHTS]);
      if (s.awake > 13) issues.push(['exceso de horas de manejo', G.FINE_FATIGUE]);
      if (issues.length) { const tot = issues.reduce((a, b) => a + b[1], 0); s.money -= tot; s.stats.fines += issues.length; toast(`👮 Control policial en ${c.name}: ${issues.map(i => i[0]).join(' y ')}. Multa ${G.money(tot)}`, 'bad', 7000); }
      else toast(`👮 Control policial en ${c.name}: todo en orden. ¡Buen viaje!`, 'ok', 4000);
    }
  }
  if (!inCity) sim.lastCity = null;
  // luces en ruta
  if (!inCity && !truck.lights && kmh > 30) { sim.lightsHint += dt; if (sim.lightsHint > 25 && !s.tips.lights) { s.tips.lights = true; toast('💡 Prendé las luces bajas: son obligatorias en ruta.', '', 5000); } }
  // peajes
  for (const tl of world.tolls) {
    if (Math.abs(tl.x - truck.x) > 30 || Math.abs(tl.z - truck.z) > 30) continue;
    const id = tl.edge.id;
    if (Math.hypot(tl.x - truck.x, tl.z - truck.z) < 14 && !(sim.tollCd[id] > s.time)) { sim.tollCd[id] = s.time + 120; s.money -= tl.price; toast(`🛂 Peaje ${tl.edge.route}: ${G.money(tl.price)} (TelePASE)`, '', 3000); }
  }
  // GPS
  sim.gpsT -= dt;
  if (sim.gpsT <= 0) { computeRoute(); sim.gpsT = 1.2; sim.gps = gpsText(); }
  // HUD
  const where = (g.edge && g.roadD < g.edge.halfW + 6 ? (g.flag === 1 && g.bridge ? g.bridge.name : g.flag === 2 ? 'Túnel Subfluvial' : g.edge.route + (g.edge.type === 'ripio' ? ' (ripio)' : '')) + '<br>' : '') + (inCity ? c.name : 'Cerca de ' + c.name) + ' · ' + c.prov + '<br>' + BIOME_INFO[info.biome].name + ' · ' + Math.round(info.elev) + ' m';
  const job = s.job ? `<b>${s.job.cargoName}</b> → ${CITY[s.job.to].name}<br>Entrega: ${G.clock(s.job.due).str}${s.time > s.job.due ? ' <span style="color:#ff7a5a">(tarde)</span>' : ` · quedan ${G.dur(s.job.due - s.time)}`}${s.job.cargoDmg > 1 ? `<br>Carga dañada ${s.job.cargoDmg.toFixed(0)}%` : ''}` : null;
  hud({
    money: G.money(s.money), clock: G.clock().str + (sim.weather === 'lluvia' ? ' 🌧️' : sim.weather === 'nieve' ? ' ❄️' : sim.weather === 'nublado' ? ' ☁️' : sim.night > 0.5 ? ' 🌙' : ' ☀️'), awake: s.awake,
    kmh, limit, gear: truck.gear === 'D' ? 'D' + truck.gearN : truck.gear, gearMode: truck.gear, rpm: truck.rpm,
    fuel: s.fuel / m.fuelTank, damage: s.damage, where: where.replace(/<br>/g, '\n'), gps: sim.gps, job, lights: truck.lights,
  });
  if (sim.whereHtml !== where) { sim.whereHtml = where; $('where').innerHTML = where; }
  setActions(contextActions());
  sim.dashT = (sim.dashT || 0) - dt;
  if (camMode === 1 && sim.dashT <= 0) {
    sim.dashT = 0.08;
    truck.drawDash({ kmh, rpm: truck.rpm, gear: truck.gear === 'D' ? 'D' + truck.gearN : truck.gear, fuel: s.fuel / m.fuelTank, clock: G.clock().str.split('· ')[1], lights: truck.lights, handbrake: input.handbrake, limit, gps: sim.gps ? sim.gps.main.replace(/^\S+ /, (m0) => /[A-Za-zÁ-ú]/.test(m0) ? m0 : '') : null });
  }
  sim.mmT -= dt;
  if (sim.mmT <= 0) { sim.mmT = 0.1; drawMinimap(truck, sim.routeSet, gpsTarget()); }
  // guardado
  sim.saveT += dt;
  if (sim.saveT > 10) { sim.saveT = 0; saveNow(); }
}
function saveNow() { const s = st(); if (!truck) return; s.x = truck.x; s.z = truck.z; s.th = truck.th; G.save(); }
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) { saveNow(); if (audio) audio.ctx.suspend(); } else if (audio && running) audio.ctx.resume(); });

window.__rdsInput = input;
window.__rds = { stop() { running = false; }, info() { return renderer.info.render; }, get truck() { return truck; }, teleport, G, sim, CITY, get camMode() { return camMode; }, set camMode(v) { camMode = v; } };
try { if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude\.ai|claudeusercontent/.test(location.host)) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { }
boot().catch(e => { console.error(e); $('loadmsg').textContent = 'Error: ' + e.message; });
