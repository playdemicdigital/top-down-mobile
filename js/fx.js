// Visual effects: particles, muzzle flashes, bullets and their glow, explosions, ground decals,
// floating numbers and screen shake. Everything is pooled; nothing is allocated per shot.
import * as THREE from 'three';
import { spriteTextures } from './textures.js';

const rgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

const VERT = `
attribute float aSize; attribute vec4 aColor; varying vec4 vColor; uniform float uScale;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
}`;
const FRAG = `
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.12, d);
  if (a * vColor.a < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
}`;

function particleSystem(scene, count, additive) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 4), size = new Float32Array(count);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: { uScale: { value: 600 } },
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = additive ? 6 : 5;
  scene.add(points);
  // simulation state
  const vel = new Float32Array(count * 3), life = new Float32Array(count), max = new Float32Array(count);
  const s0 = new Float32Array(count), s1 = new Float32Array(count), grav = new Float32Array(count), drag = new Float32Array(count);
  const a0 = new Float32Array(count);
  let next = 0, live = 0;
  return {
    mat,
    emit(x, y, z, vx, vy, vz, lifetime, sizeA, sizeB, colour, alpha, gravity = 0, dragK = 0) {
      const i = next; next = (next + 1) % count;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      life[i] = max[i] = lifetime; s0[i] = sizeA; s1[i] = sizeB; grav[i] = gravity; drag[i] = dragK; a0[i] = alpha;
      col[i * 4] = colour[0]; col[i * 4 + 1] = colour[1]; col[i * 4 + 2] = colour[2]; col[i * 4 + 3] = alpha;
      size[i] = sizeA;
      live = count;      // conservative: scan everything while anything may be alive
    },
    update(dt) {
      if (!live) return;
      let any = false;
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) { size[i] = 0; col[i * 4 + 3] = 0; continue; }
        any = true;
        const k = Math.max(0, 1 - drag[i] * dt);
        vel[i * 3] *= k; vel[i * 3 + 2] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * k - grav[i] * dt;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < 0.03) { pos[i * 3 + 1] = 0.03; vel[i * 3 + 1] *= -0.3; }
        const t = 1 - life[i] / max[i];
        size[i] = s0[i] + (s1[i] - s0[i]) * t;
        col[i * 4 + 3] = a0[i] * (1 - t * t);
      }
      if (!any) live = 0;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
    },
    clear() { life.fill(0); size.fill(0); geo.attributes.aSize.needsUpdate = true; live = 0; },
  };
}

export function createFx(scene, camera, overlay, density = 1) {
  const tex = spriteTextures();
  const glowParts = particleSystem(scene, 420, true);
  const dustParts = particleSystem(scene, 300, false);
  const n = (k) => Math.max(1, Math.round(k * density));
  const R = Math.random;

  // ---- flat decals on the ground ---------------------------------------------------------------
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  function decalPool(count, map, blending, order) {
    const list = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending, opacity: 0, fog: blending !== THREE.AdditiveBlending });
      const m = new THREE.Mesh(flat, mat);
      m.visible = false; m.renderOrder = order; m.frustumCulled = false;
      scene.add(m);
      list.push({ mesh: m, mat, t: 0, dur: 0, from: 1, to: 1, alpha: 1, hold: false });
    }
    let next = 0;
    return {
      list,
      take() { const d = list[next]; next = (next + 1) % count; return d; },
    };
  }
  const scorches = decalPool(22, tex.scorch, THREE.NormalBlending, 1);
  const rings = decalPool(14, tex.ring, THREE.AdditiveBlending, 3);
  const dangers = decalPool(10, tex.danger, THREE.NormalBlending, 3);
  const pools = decalPool(10, tex.pool, THREE.AdditiveBlending, 3);
  let scorchY = 0.02;

  function decal(pool, x, z, colour, from, to, dur, alpha, y = 0.06) {
    const d = pool.take();
    d.mesh.visible = true; d.mesh.position.set(x, y, z); d.mesh.scale.setScalar(from);
    d.mat.color.setHex(colour); d.mat.opacity = alpha;
    d.t = 0; d.dur = dur; d.from = from; d.to = to; d.alpha = alpha; d.grow = false;
    return d;
  }

  // ---- muzzle flashes --------------------------------------------------------------------------
  const flashes = [];
  for (let i = 0; i < 10; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.flash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    s.visible = false; s.renderOrder = 7;
    scene.add(s);
    flashes.push({ sprite: s, t: 0 });
  }
  let nextFlash = 0;

  // ---- bullets ---------------------------------------------------------------------------------
  const MAXB = 200;
  const boltGeo = new THREE.BoxGeometry(1, 1, 1);
  const bolts = new THREE.InstancedMesh(boltGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }), MAXB);
  bolts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bolts.frustumCulled = false; bolts.count = 0; bolts.renderOrder = 4;
  const halos = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ map: tex.glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), MAXB);
  halos.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  halos.frustumCulled = false; halos.count = 0; halos.renderOrder = 4;
  scene.add(bolts, halos);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  const UP = new THREE.Vector3(0, 1, 0), FLATQ = new THREE.Quaternion();

  // ---- floating text ---------------------------------------------------------------------------
  const texts = [];
  for (let i = 0; i < 26; i++) {
    const el = document.createElement('span');
    el.className = 'pop';
    overlay.appendChild(el);
    texts.push({ el, t: 0, dur: 0, x: 0, y: 0, z: 0 });
  }
  let nextText = 0;
  const proj = new THREE.Vector3();

  let trauma = 0;
  const shakeOffset = new THREE.Vector3();

  const fx = {
    shakeOffset,
    setViewport(heightPx, fovDeg) {
      const scale = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
      glowParts.mat.uniforms.uScale.value = scale; dustParts.mat.uniforms.uScale.value = scale;
    },

    /** Bright sparks flying from a hit. */
    sparks(x, y, z, dx, dz, count = 6, colour = 0xffd27a) {
      const col = rgb(colour);
      for (let i = 0; i < n(count); i++) {
        const sp = 3 + R() * 7, a = Math.atan2(dx, dz) + (R() - 0.5) * 1.6;
        glowParts.emit(x, y, z, Math.sin(a) * sp, 1 + R() * 4, Math.cos(a) * sp, 0.18 + R() * 0.22, 0.16, 0.04, col, 1, 12, 1.5);
      }
    },
    /** A soft puff: dust, smoke or splinters by colour. */
    puff(x, y, z, count = 5, colour = 0xc9a777, spread = 1.6, size = 0.7, life = 0.55, rise = 0.8) {
      const col = rgb(colour);
      for (let i = 0; i < n(count); i++) {
        const a = R() * 6.283, sp = R() * spread;
        dustParts.emit(x + (R() - 0.5) * 0.3, y, z + (R() - 0.5) * 0.3, Math.cos(a) * sp, rise * (0.4 + R()), Math.sin(a) * sp, life * (0.7 + R() * 0.6), size * 0.5, size * (1.4 + R()), col, 0.55, -0.3, 2.2);
      }
    },
    /** Chunks thrown outward that fall back down (crate splinters, scrip glints). */
    debris(x, y, z, count = 8, colour = 0x9a6a3a) {
      const col = rgb(colour);
      for (let i = 0; i < n(count); i++) {
        const a = R() * 6.283, sp = 1.5 + R() * 4;
        dustParts.emit(x, y + R() * 0.5, z, Math.cos(a) * sp, 3 + R() * 4, Math.sin(a) * sp, 0.5 + R() * 0.4, 0.22, 0.12, col, 1, 16, 0.6);
      }
    },
    /** Glitter rising around something worth picking up. */
    glint(x, y, z, colour = 0xffd66b) {
      const col = rgb(colour);
      glowParts.emit(x + (R() - 0.5) * 0.7, y + R() * 0.6, z + (R() - 0.5) * 0.7, 0, 0.6 + R() * 0.6, 0, 0.7 + R() * 0.5, 0.05, 0.2, col, 0.9, 0, 0);
    },
    burst(x, y, z, colour = 0xffd66b, count = 14) {
      const col = rgb(colour);
      for (let i = 0; i < n(count); i++) {
        const a = R() * 6.283, sp = 2 + R() * 3.5;
        glowParts.emit(x, y, z, Math.cos(a) * sp, 1.5 + R() * 3, Math.sin(a) * sp, 0.35 + R() * 0.3, 0.26, 0.05, col, 1, 6, 2.5);
      }
    },
    muzzle(x, y, z, colour = 0xffd08a, size = 1.6) {
      const f = flashes[nextFlash]; nextFlash = (nextFlash + 1) % flashes.length;
      f.sprite.visible = true; f.sprite.position.set(x, y, z);
      f.sprite.scale.setScalar(size * (0.85 + R() * 0.4));
      f.sprite.material.color.setHex(colour); f.sprite.material.rotation = R() * 6.283; f.sprite.material.opacity = 1;
      f.t = 0.055;
      decal(pools, x, z, colour, size * 3.4, size * 3.4, 0.07, 0.42);
    },
    explosion(x, z, radius) {
      const fire = rgb(0xffa43a), hot = rgb(0xfff0b0), dark = rgb(0x2c2623);
      for (let i = 0; i < n(26); i++) {
        const a = R() * 6.283, sp = radius * (1 + R() * 2.4);
        glowParts.emit(x, 0.5 + R() * 0.6, z, Math.cos(a) * sp, 2 + R() * 6, Math.sin(a) * sp, 0.35 + R() * 0.35, radius * 0.5, radius * 0.12, i % 3 ? fire : hot, 1, 5, 3.2);
      }
      for (let i = 0; i < n(14); i++) {
        const a = R() * 6.283, sp = radius * (0.3 + R() * 0.9);
        dustParts.emit(x, 0.6, z, Math.cos(a) * sp, 1.5 + R() * 2.5, Math.sin(a) * sp, 0.9 + R() * 0.7, radius * 0.4, radius * 1.0, dark, 0.6, -0.6, 1.6);
      }
      const f = flashes[nextFlash]; nextFlash = (nextFlash + 1) % flashes.length;
      f.sprite.visible = true; f.sprite.position.set(x, 1, z); f.sprite.scale.setScalar(radius * 2.6);
      f.sprite.material.color.setHex(0xffc060); f.sprite.material.opacity = 1; f.t = 0.12;
      decal(rings, x, z, 0xffb050, radius * 0.5, radius * 2.3, 0.35, 0.9);
      decal(pools, x, z, 0xff9a40, radius * 5, radius * 6, 0.3, 0.6);
      fx.scorch(x, z, radius * 1.5);
      fx.shake(0.5);
    },
    scorch(x, z, size) {
      scorchY = scorchY > 0.04 ? 0.02 : scorchY + 0.001;       // stack overlapping marks cleanly
      const d = decal(scorches, x, z, 0xffffff, size, size, 40, 0.75, scorchY);
      d.mesh.rotation.y = R() * 6.283;
    },
    ring(x, z, from, to, dur = 0.4, colour = 0xffffff, alpha = 0.8) { return decal(rings, x, z, colour, from * 2, to * 2, dur, alpha); },
    /** A filled warning circle that fades in until something lands there. */
    danger(x, z, radius, dur) {
      const d = decal(dangers, x, z, 0xff4a2a, radius * 2, radius * 2, dur, 0.85);
      d.grow = true;
      return d;
    },
    text(x, y, z, str, cls = '') {
      const t = texts[nextText]; nextText = (nextText + 1) % texts.length;
      t.el.textContent = str; t.el.className = `pop on ${cls}`;
      t.x = x + (R() - 0.5) * 0.5; t.y = y; t.z = z; t.t = 0; t.dur = cls.includes('big') ? 1.3 : 0.75;
    },
    shake(amount) { trauma = Math.min(1, trauma + amount); },

    /** Draw the live bullets. Each has x, y, z, dx, dz, len, width, colour, glow. */
    drawBullets(list) {
      let i = 0;
      for (const b of list) {
        if (i >= MAXB) break;
        q.setFromAxisAngle(UP, Math.atan2(b.dx, b.dz));
        m4.compose(v.set(b.x, b.y, b.z), q, s.set(b.width, b.width, b.len));
        bolts.setMatrixAt(i, m4);
        bolts.setColorAt(i, c.setHex(b.colour));
        m4.compose(v.set(b.x, 0.07, b.z), FLATQ, s.set(b.glow, 1, b.glow));
        halos.setMatrixAt(i, m4);
        halos.setColorAt(i, c);
        i++;
      }
      bolts.count = halos.count = i;
      bolts.instanceMatrix.needsUpdate = true; halos.instanceMatrix.needsUpdate = true;
      if (bolts.instanceColor) bolts.instanceColor.needsUpdate = true;
      if (halos.instanceColor) halos.instanceColor.needsUpdate = true;
    },

    update(dt, width, height) {
      glowParts.update(dt); dustParts.update(dt);
      for (const f of flashes) {
        if (!f.sprite.visible) continue;
        f.t -= dt;
        if (f.t <= 0) f.sprite.visible = false; else f.sprite.material.opacity = Math.min(1, f.t / 0.04);
      }
      for (const pool of [scorches, rings, dangers, pools]) {
        for (const d of pool.list) {
          if (!d.mesh.visible) continue;
          d.t += dt;
          const k = d.t / d.dur;
          if (k >= 1) { d.mesh.visible = false; continue; }
          d.mesh.scale.setScalar(d.from + (d.to - d.from) * (1 - (1 - k) * (1 - k)));
          if (pool === scorches) d.mat.opacity = d.alpha * Math.min(1, (1 - k) * 8);
          else if (d.grow) d.mat.opacity = d.alpha * (0.25 + 0.75 * k) * (0.8 + 0.2 * Math.sin(d.t * 30));
          else d.mat.opacity = d.alpha * (1 - k);
        }
      }
      for (const t of texts) {
        if (t.dur <= 0) continue;
        t.t += dt;
        if (t.t >= t.dur) { t.dur = 0; t.el.className = 'pop'; continue; }
        proj.set(t.x, t.y + t.t * 1.6, t.z).project(camera);
        const px = (proj.x * 0.5 + 0.5) * width, py = (-proj.y * 0.5 + 0.5) * height;
        t.el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
        t.el.style.opacity = String(Math.min(1, (t.dur - t.t) * 4));
      }
      trauma = Math.max(0, trauma - dt * 1.9);
      const k = trauma * trauma * 0.55;
      shakeOffset.set((R() - 0.5) * k, (R() - 0.5) * k * 0.5, (R() - 0.5) * k);
    },

    clear() {
      glowParts.clear(); dustParts.clear();
      for (const f of flashes) f.sprite.visible = false;
      for (const pool of [scorches, rings, dangers, pools]) for (const d of pool.list) d.mesh.visible = false;
      for (const t of texts) { t.dur = 0; t.el.className = 'pop'; }
      bolts.count = halos.count = 0; trauma = 0;
    },
  };
  return fx;
}
