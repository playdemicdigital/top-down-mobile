// Small pictures of the weapons for the HUD and the outfitter, rendered once from the 3D models.
import * as THREE from 'three';
import { WEAPONS } from './config.js';

/** @returns {Record<string, string>} weapon id -> PNG data URL ('' when it could not be drawn) */
export function renderWeaponIcons(assets) {
  const out = {};
  let renderer;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 330; canvas.height = 186;
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff2dd, 0x5a4636, 2.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 4, 2); scene.add(key);
    const cam = new THREE.OrthographicCamera(-0.62, 0.62, 0.35, -0.35, 0.1, 10);
    cam.position.set(-3, 0.5, 0.25); cam.lookAt(0, 0, 0);         // side-on with the barrel to the right, a little from above
    for (const [id, w] of Object.entries(WEAPONS)) {
      const model = assets.models?.[w.model];
      if (!model) { out[id] = ''; continue; }
      const mat = new THREE.MeshLambertMaterial({ map: model.map, color: w.tint ?? 0xffffff });
      const mesh = new THREE.Mesh(model.geometry, mat);
      // fill the frame whatever the weapon's proportions
      const tall = model.size[1];
      const k = Math.min(1.1, 0.6 / Math.max(tall, 0.18));
      mesh.scale.setScalar(k);
      scene.add(mesh);
      renderer.render(scene, cam);
      out[id] = canvas.toDataURL('image/png');
      scene.remove(mesh);
      mat.dispose();
    }
  } catch (err) {
    console.warn('weapon pictures could not be drawn:', err.message);
  }
  try { renderer?.dispose(); renderer?.forceContextLoss?.(); } catch { /* nothing to free */ }
  for (const id of Object.keys(WEAPONS)) out[id] = out[id] || '';
  return out;
}
