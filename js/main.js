// Boot, renderer, camera, lights and the frame loop. Screens and saves are in ui.js and save.js,
// the mission itself in game.js.
import * as THREE from 'three';
import { BUILD, QUALITY, WEAPONS } from './config.js';
import { MISSIONS } from './missions.js';
import * as save from './save.js';
import { loadAll } from './models.js';
import { createControls } from './controls.js';
import { createFx } from './fx.js';
import { createMission } from './game.js';
import { createUI } from './ui.js';
import { renderWeaponIcons } from './icons.js';
import { initAudio, unlockAudio, setVolumes, music, sfx, pauseAudio } from './audio.js';

const MODELS = ['crate', 'barrel', 'keg', 'truck', 'cactus', 'rock', 'lamp', 'sandbags', 'tent', 'tower', 'shack', 'depot', 'minecart', 'deadtree',
  'cache', 'strongbox', 'relic', 'medkit', 'ammo', 'revolver', 'smg', 'shotgun', 'rifle', 'longrifle', 'launcher'];
const RIGS = ['warden', 'jackal', 'bruiser', 'sharpshooter', 'foreman', 'miner'];

// The camera looks down and a little sideways, so buildings show two faces.
const VIEW_YAW = -0.33, VIEW_PITCH = 0.94, FOV = 32;
const view = {
  fwdX: -Math.sin(VIEW_YAW), fwdZ: -Math.cos(VIEW_YAW), rightX: Math.cos(VIEW_YAW), rightZ: -Math.sin(VIEW_YAW),
  width: innerWidth, height: innerHeight, dist: 30,
};
const camDir = new THREE.Vector3(Math.sin(VIEW_YAW) * Math.cos(VIEW_PITCH), Math.sin(VIEW_PITCH), Math.cos(VIEW_YAW) * Math.cos(VIEW_PITCH));

const canvas = document.getElementById('view');
let renderer, scene, camera, fx, controls, ui, assets;
let sun, hemi, lantern, flashLight;
const lampPool = [];
let quality = 'high', qualityName = 'auto';
let mission = null, missionIndex = 0, mode = 'boot';      // boot | menu | play | paused | result
const focus = new THREE.Vector3(), camTarget = new THREE.Vector3(), tmp = new THREE.Vector3();
let last = 0, slowFrames = 0, frames = 0, lampTick = 0;

function pickQuality(name) {
  if (name !== 'auto') return name;
  const small = Math.min(screen.width, screen.height) < 500;
  const cores = navigator.hardwareConcurrency || 4;
  return cores <= 2 ? 'low' : (small && (window.devicePixelRatio || 1) < 2 ? 'medium' : 'high');
}

function applyQuality() {
  const q = QUALITY[quality];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
  renderer.shadowMap.enabled = q.shadows;
  sun.castShadow = q.shadows;
  if (q.shadows && sun.shadow.mapSize.x !== q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    sun.shadow.map?.dispose(); sun.shadow.map = null;
  }
  scene.traverse((o) => { if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true; });
  resize();
}

function resize() {
  const w = innerWidth, h = innerHeight;
  view.width = w; view.height = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // far enough back to see 12 m across a tall screen and 13 m up a wide one
  const t = Math.tan((FOV * Math.PI) / 360);
  view.dist = Math.max(11.5 / (2 * t * camera.aspect), 12 / (2 * t));
  camera.near = Math.max(1, view.dist - 26); camera.far = view.dist + 90;
  camera.updateProjectionMatrix();
  fx?.setViewport(h * renderer.getPixelRatio(), FOV);
  // the shadow box follows the camera's footprint on the ground
  const reach = Math.max(2 * t * view.dist * camera.aspect, (2 * t * view.dist) / Math.sin(VIEW_PITCH)) * 0.62 + 6;
  const sc = sun.shadow.camera;
  sc.left = -reach; sc.right = reach; sc.top = reach; sc.bottom = -reach; sc.near = 1; sc.far = 160;
  sc.updateProjectionMatrix();
  if (scene.fog && mission) setFog(mission.level.mood);
}

function setFog(mood) {
  scene.fog.color.setHex(mood.fog);
  scene.background.setHex(mood.fog);
  scene.fog.near = view.dist * 0.9;
  scene.fog.far = view.dist * (mood.fogFar / 17);
}

function setMood(mood) {
  setFog(mood);
  sun.color.setHex(mood.sun.color); sun.intensity = mood.sun.intensity;
  sun.userData.dir = new THREE.Vector3(...mood.sun.dir).normalize();
  hemi.color.setHex(mood.hemi.sky); hemi.groundColor.setHex(mood.hemi.ground); hemi.intensity = mood.hemi.intensity;
  renderer.toneMappingExposure = mood.exposure;
  lantern.visible = mood.lantern > 0;
  lantern.intensity = 26 * mood.lantern;
  const lamps = mood.lamps > 0 || mission?.level.lights.length > 0;
  for (const l of lampPool) { l.visible = lamps; l.intensity = 0; }
  ui.setVignette(mood.vignette);
}

// ---------------------------------------------------------------------------------------------
// Missions
// ---------------------------------------------------------------------------------------------
function startMission(index) {
  unlockAudio();
  endMission();
  missionIndex = index;
  const def = MISSIONS[index];
  mission = createMission({
    scene, camera, assets, fx, controls, hud: ui.hud, view,
    onEnd: finishMission,
    onPause: pause,
    onMusic: (name) => music(name),
  }, def);
  setMood(def.moodDef);
  mission.focus(focus); camTarget.copy(focus);
  placeCamera(0);
  ui.hideMenus();
  ui.hud.show(true);
  ui.hud.toast(`${def.name}: ${def.objective.text}`, 'good');
  mode = 'play';
  music('combat');
  sfx('whistle', { vol: 0.5 });
  last = performance.now();
  // compile shaders before the first visible frame
  try { renderer.compile(scene, camera); } catch { /* compile is only a warm-up */ }
}

function endMission() {
  if (!mission) return;
  mission.dispose();
  mission = null;
}

function finishMission({ result, mission: def, run }) {
  const slip = result === 'done' ? save.completeMission(def, run) : save.failMission(run);
  mode = 'result';
  ui.hud.show(false);
  ui.showResult({ result, mission: def, run, slip, index: missionIndex });
  music('menu');
}

function pause() {
  if (mode !== 'play' || mission?.ended) return;
  mode = 'paused';
  controls.setEnabled(false);
  ui.show('pause');
  sfx('ui_tap');
}
function resume() {
  if (mode !== 'paused') return;
  mode = 'play';
  ui.hideMenus();
  controls.setEnabled(true);
  last = performance.now();
}
function toTitle() {
  // leaving the mission view for the menus
  endMission();
  ui.hud.show(false);
  mode = 'menu';
  music('menu');
}

// ---------------------------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------------------------
function placeCamera(dt) {
  const lvl = mission.level;
  mission.focus(focus);
  // keep the view inside the canyon
  const padX = Math.min(lvl.width / 2 - 1, 5), padZ = Math.min(lvl.depth / 2 - 1, 4);
  focus.x = Math.max(padX, Math.min(lvl.width - padX, focus.x));
  focus.z = Math.max(padZ, Math.min(lvl.depth - padZ, focus.z));
  const k = dt ? 1 - Math.exp(-dt * 6.5) : 1;
  camTarget.lerp(focus, k);
  camera.position.copy(camTarget).addScaledVector(camDir, view.dist).add(fx.shakeOffset);
  tmp.copy(camTarget).add(fx.shakeOffset);
  camera.lookAt(tmp);
  // sun and its shadow box ride along
  sun.target.position.copy(camTarget);
  sun.position.copy(camTarget).addScaledVector(sun.userData.dir, 70);
  sun.target.updateMatrixWorld();
}

function updateLights(dt, time) {
  const p = mission.player;
  if (lantern.visible) lantern.position.set(p.x, 2.3, p.z);
  if (flashLight.intensity > 0) flashLight.intensity = Math.max(0, flashLight.intensity - dt * 900);
  lampTick -= dt;
  const lights = mission.level.lights;
  if (lampTick <= 0) {
    lampTick = 0.25;
    for (const l of lights) l.d = Math.hypot(l.x - p.x, l.z - p.z);
    lights.sort((a, b) => a.d - b.d);
  }
  for (let i = 0; i < lampPool.length; i++) {
    const lamp = lampPool[i], l = lights[i];
    if (!l || !lamp.visible) { lamp.intensity = 0; continue; }
    const flick = 1 + l.flicker * (Math.sin(time * 9 + i * 2.1) * 0.5 + Math.sin(time * 23.7 + i) * 0.5);
    lamp.position.set(l.x, l.y, l.z);
    lamp.color.setHex(l.color); lamp.distance = l.radius * 1.5;
    lamp.intensity = 34 * l.power * flick;
    if (l.pool) l.pool.material.opacity = l.baseOpacity * flick;
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000;
  last = now;
  if (mode !== 'play' || !mission) return;
  const dt = Math.min(0.05, Math.max(0.001, raw));
  mission.update(dt);
  if (!mission) return;                       // the mission ended inside update
  fx.update(dt, view.width, view.height);
  placeCamera(dt);
  updateLights(dt, now / 1000);
  renderer.render(scene, camera);

  // drop a quality step if the device cannot keep up
  if (qualityName === 'auto') {
    frames++;
    if (raw > 0.034) slowFrames++;
    if (frames >= 150) {
      if (slowFrames > 75 && quality !== 'low') {
        quality = quality === 'high' ? 'medium' : 'low';
        applyQuality();
      }
      frames = 0; slowFrames = 0;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------------------------
async function start(hot) {
  const state = save.load(hot);
  qualityName = state.opts.quality;
  quality = pickQuality(qualityName);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15100d);
  scene.fog = new THREE.Fog(0x15100d, 30, 90);
  camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 1, 200);

  hemi = new THREE.HemisphereLight(0xffffff, 0x886644, 1);
  sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.userData.dir = new THREE.Vector3(-0.5, 1, 0.4).normalize();
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  sun.shadow.mapSize.set(QUALITY[quality].shadow || 1024, QUALITY[quality].shadow || 1024);
  lantern = new THREE.PointLight(0xffc27a, 0, 13, 1.6);
  flashLight = new THREE.PointLight(0xffd9a0, 0, 12, 1.8);
  scene.add(hemi, sun, sun.target, lantern, flashLight);
  for (let i = 0; i < (quality === 'low' ? 2 : 4); i++) { const l = new THREE.PointLight(0xffb060, 0, 14, 1.7); l.visible = false; lampPool.push(l); scene.add(l); }

  const hudEl = document.getElementById('hud');
  controls = createControls(hudEl, hudEl);
  fx = createFx(scene, camera, document.getElementById('pops'), QUALITY[quality].particles);
  // muzzle flashes light the ground for a moment
  const muzzle = fx.muzzle;
  fx.muzzle = (x, y, z, colour, size) => { muzzle(x, y, z, colour, size); flashLight.position.set(x, y + 0.4, z); flashLight.color.setHex(colour); flashLight.intensity = 40 * size; };

  ui = createUI({
    deploy: (i) => startMission(i),
    resume,
    restart: () => startMission(missionIndex),
    quit: () => { toTitle(); ui.show('missions'); },
    title: () => toTitle(),
    options: (o) => {
      setVolumes({ sfx: o.sfx, music: o.music });
      if (o.quality !== qualityName) { qualityName = o.quality; quality = pickQuality(qualityName); applyQuality(); }
    },
  }, view);
  setVolumes({ sfx: state.opts.sfx, music: state.opts.music });
  applyQuality();

  addEventListener('resize', resize);
  addEventListener('orientationchange', () => setTimeout(resize, 250));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (mode === 'play') pause(); pauseAudio(true); } else pauseAudio(false);
  });
  for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, unlockAudio, { capture: true, passive: true });
  // stop the page itself from scrolling or zooming under the game
  document.addEventListener('touchmove', (e) => { if (!e.target.closest?.('.scroll, .card')) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  ui.setLoading(0.03, 'Loading the Gulch');
  initAudio();
  const loaded = await loadAll({ models: MODELS, rigs: RIGS }, (f) => ui.setLoading(0.05 + f * 0.9, 'Loading the Gulch'));
  let manifest = {};
  try { const res = await fetch('assets/models/manifest.json'); if (res.ok) manifest = await res.json(); } catch { /* grips fall back to defaults */ }
  assets = { ...loaded, manifest, cache: new Map() };
  for (const m of Object.values(assets.models)) if (m?.map) m.map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  ui.setIcons(renderWeaponIcons(assets));
  ui.setTitleArt();
  ui.setLoading(1, 'Ready');
  mode = 'menu';
  ui.show('title');
  ui.hideLoading();
  music('menu');
  requestAnimationFrame((t) => { last = t; frame(t); });

  // handles for tests and tinkering in the console
  window.cinder = {
    BUILD, save, ui, WEAPONS, MISSIONS, view,
    get mission() { return mission; },
    get mode() { return mode; },
    get quality() { return quality; },
    start: startMission, pause, resume, renderer, scene, camera, controls, fx, assets,
    /** Run the mission forward without drawing (for scripted tests). */
    step(n, dt = 1 / 30) {
      for (let i = 0; i < n && mission && mode === 'play'; i++) { mission.update(dt); if (!mission) break; fx.update(dt, view.width, view.height); }
    },
  };

  if ('serviceWorker' in navigator && window.top === window.self && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
