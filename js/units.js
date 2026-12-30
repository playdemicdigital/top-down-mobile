// What a character looks like on screen: the rigged model, its animation, the weapon in its
// hand, the ring under its feet, its health bar. Game rules live in game.js.
import * as THREE from 'three';
import { WEAPONS } from './config.js';
import { spriteTextures } from './textures.js';

const P = new THREE.Vector3(), M = new THREE.Vector3();
const FAT = 1.75, TALL = 1.3;          // guns are thin seen from above: thicken them so they read
const ringGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const capsule = new THREE.CapsuleGeometry(0.2, 0.55, 3, 8).translate(0, 0.48, 0);
const gunBox = new THREE.BoxGeometry(0.12, 0.16, 1);

const FALLBACKS = { runShoot: ['shoot', 'run', 'idle'], walkShoot: ['runShoot', 'shoot', 'walk', 'idle'], walk: ['run', 'idle'], run: ['walk', 'idle'], shoot: ['idle'], idle: [] };
const CYCLES = { run: 1, runShoot: 1, walk: 2, walkShoot: 2 };      // clips whose steps should stay in phase

/**
 * @param {object} assets   loaded models and rigs
 * @param {string} rigName
 * @param {number} height   world height of the character
 */
export function makeUnit(assets, rigName, height, tint = 0x9aa3ad) {
  const rig = assets.rigs?.[rigName];
  const holder = new THREE.Group();
  holder.rotation.order = 'YXZ';
  let inst = null, root, mesh;
  if (rig) {
    inst = rig.create();
    root = inst.root; mesh = inst.mesh;
  } else {
    root = new THREE.Group();
    mesh = new THREE.Mesh(capsule, new THREE.MeshLambertMaterial({ color: tint }));
    mesh.castShadow = true;
    root.add(mesh);
  }
  root.scale.setScalar(height);
  holder.add(root);

  const unit = {
    holder, root, mesh, inst, height, anim: '', gun: null, ring: null, bar: null, flashT: 0, ghost: null,

    /** Cross-fade to a clip, falling back to the closest one the rig has. */
    play(name, fade = 0.16, speed = 1) {
      if (!inst) return;
      let clip = name;
      if (!inst.actions[clip]) clip = (FALLBACKS[name] || []).find((n) => inst.actions[n]);
      if (!clip) return;
      const next = inst.actions[clip];
      next.timeScale = speed;
      if (clip === unit.anim) return;
      const prev = inst.actions[unit.anim];
      next.reset(); next.play();
      if (prev) {
        if (CYCLES[clip] && CYCLES[clip] === CYCLES[unit.anim]) next.time = prev.time % next.getClip().duration;
        prev.crossFadeTo(next, fade, false);
      }
      unit.anim = clip;
    },

    /** Put a weapon model in the right hand. */
    setGun(weaponId) {
      if (unit.gun) { root.remove(unit.gun.mesh); unit.gun = null; }
      if (!weaponId) return;
      const w = WEAPONS[weaponId], model = assets.models?.[w.model], info = assets.manifest?.[w.model] || {};
      const key = `gun:${weaponId}`;
      if (!assets.cache.has(key)) assets.cache.set(key, new THREE.MeshLambertMaterial({ map: model?.map || null, color: w.tint ?? (model ? 0xffffff : 0x3a3a40) }));
      const gm = new THREE.Mesh(model?.geometry || gunBox, assets.cache.get(key));
      gm.castShadow = true;
      root.add(gm);
      unit.gun = { mesh: gm, len: w.len * (height / 1.85), grip: info.grip || [0, 0, -0.3], muzzle: info.muzzle || [0, 0.1, 0.5], id: weaponId };
    },

    /** A coloured circle on the ground under the character. */
    setRing(colour, radius, opacity = 0.85) {
      if (!unit.ring) {
        const mat = new THREE.MeshBasicMaterial({ map: spriteTextures().ring, transparent: true, depthWrite: false, fog: false });
        unit.ring = new THREE.Mesh(ringGeo, mat);
        unit.ring.position.y = 0.045; unit.ring.renderOrder = 2;
        holder.add(unit.ring);
      }
      unit.ring.material.color.setHex(colour); unit.ring.material.opacity = opacity;
      unit.ring.scale.setScalar(radius * 2);
      unit.ring.visible = true;
    },

    /** A silhouette that shows through whatever stands between the character and the camera. */
    addGhost(colour) {
      if (!inst || unit.ghost) return;
      const mat = new THREE.MeshBasicMaterial({ color: colour, blending: THREE.AdditiveBlending, depthFunc: THREE.GreaterDepth, depthWrite: false, fog: false });
      const ghost = new THREE.SkinnedMesh(mesh.geometry, mat);
      ghost.frustumCulled = false;
      mesh.parent.add(ghost);
      ghost.bind(mesh.skeleton, mesh.bindMatrix);
      ghost.renderOrder = 9; mesh.renderOrder = 10;
      unit.ghost = ghost;
    },

    /** A small health bar floating above the head, hidden until first shown. */
    setBar(frac, colour = 0xe0452f) {
      if (!unit.bar) {
        const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x140c0a, transparent: true, opacity: 0.75, depthTest: false, fog: false }));
        const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: colour, depthTest: false, fog: false }));
        bg.center.set(0, 0.5); fg.center.set(0, 0.5);
        bg.renderOrder = 20; fg.renderOrder = 21;
        const w = Math.max(1.0, height * 0.55);
        bg.scale.set(w, 0.15, 1); fg.scale.set(w, 0.09, 1);
        bg.position.set(-w / 2, height + 0.45, 0); fg.position.copy(bg.position);
        const g = new THREE.Group();
        g.add(bg, fg);
        unit.bar = { group: g, fg, w };
      }
      if (!unit.bar.group.parent) holder.parent?.add(unit.bar.group);
      unit.bar.fg.scale.x = Math.max(0.001, unit.bar.w * frac);
      unit.bar.group.visible = frac > 0;
    },

    flash(time = 0.09) { unit.flashT = time; },

    /** Advance the animation and keep the gun, flash and bar in place. Call once per frame. */
    tick(dt) {
      if (inst) inst.mixer.update(dt);
      if (unit.flashT > 0) {
        unit.flashT -= dt;
        const k = unit.flashT > 0 ? 0.85 : 0;
        if (mesh.material.emissive) mesh.material.emissive.setRGB(k, k * 0.8, k * 0.6);
      }
      if (unit.gun) {
        const g = unit.gun, k = g.len / height;
        if (inst?.hand) {
          holder.updateMatrixWorld(true);
          inst.hand.getWorldPosition(P); root.worldToLocal(P);
        } else P.set(-0.2, 0.55, 0.22);
        g.mesh.scale.set(k * FAT, k * TALL, k);
        g.mesh.position.set(P.x - g.grip[0] * k * FAT, P.y - g.grip[1] * k * TALL, P.z - g.grip[2] * k);
      }
      if (unit.bar?.group.visible) unit.bar.group.position.set(holder.position.x, 0, holder.position.z);
    },

    /** World position of the gun's muzzle (or a point in front of the chest). */
    muzzle(out = M) {
      if (unit.gun) {
        unit.gun.mesh.updateWorldMatrix(true, false);
        return out.fromArray(unit.gun.muzzle).applyMatrix4(unit.gun.mesh.matrixWorld);
      }
      holder.updateWorldMatrix(true, false);
      return out.set(0, height * 0.62, 0.6).applyMatrix4(holder.matrixWorld);
    },

    setOpacity(a) {
      mesh.material.transparent = a < 1; mesh.material.opacity = a;
      if (unit.gun) unit.gun.mesh.visible = a > 0.5;
    },

    dispose() {
      holder.removeFromParent();
      unit.bar?.group.removeFromParent();
      if (inst) { inst.mixer.stopAllAction(); mesh.material.dispose(); }
      unit.ghost?.material.dispose();
      unit.ring?.material.dispose();
      if (unit.bar) for (const s of unit.bar.group.children) s.material.dispose();
    },
  };
  return unit;
}

/** A standalone weapon mesh (for the shop's turntable and for pickups). */
export function gunMesh(assets, weaponId) {
  const w = WEAPONS[weaponId], model = assets.models?.[w.model];
  const mat = new THREE.MeshLambertMaterial({ map: model?.map || null, color: w.tint ?? (model ? 0xffffff : 0x3a3a40) });
  return new THREE.Mesh(model?.geometry || gunBox, mat);
}
