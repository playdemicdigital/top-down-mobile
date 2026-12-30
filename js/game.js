// One mission being played: the player, the Jackals, bullets, explosions, pickups, objectives.
// main.js owns the renderer, camera and lights and calls update(dt) every frame.
import * as THREE from 'three';
import { PLAYER, WEAPONS, ENEMIES, BREAKABLE, weaponStats } from './config.js';
import * as save from './save.js';
import { buildLevel } from './level.js';
import { makeUnit } from './units.js';
import { sfx } from './audio.js';
import { spriteTextures } from './textures.js';

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const rint = (a, b) => Math.floor(rnd(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const turnTo = (a, b, max) => a + clamp(angDiff(a, b), -max, max);
const V = new THREE.Vector3(), V2 = new THREE.Vector3();
const flatGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const coinGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.05, 10).rotateX(Math.PI / 2);
const stickGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.42, 6).rotateX(Math.PI / 2);

/**
 * @param ctx  { scene, camera, assets, fx, controls, hud, view, onEnd }
 *             view: { fwdX, fwdZ, rightX, rightZ, width, height } kept current by main.js
 * @param mission  an entry of MISSIONS
 */
export function createMission(ctx, mission) {
  const { scene, camera, assets, fx, controls, hud } = ctx;
  const level = buildLevel(mission, assets);
  scene.add(level.group);
  const sprites = spriteTextures();
  const totals = save.playerTotals();
  const state = save.get();
  const scripMult = save.scripMultiplier();
  const own = new THREE.Group();          // everything this mission adds besides the level
  scene.add(own);
  const mats = {
    coin: new THREE.MeshLambertMaterial({ color: 0xf2b632, emissive: 0x6a4300 }),
    stick: new THREE.MeshLambertMaterial({ color: 0xc43a2a }),
    laser: new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  };
  const pickupMats = new Map();

  const run = { time: 0, kills: 0, scrip: 0, damage: 0, medkits: 0, relics: 0, shots: 0 };
  let phase = 'main';                     // main -> exit -> done | failed
  let ended = false, endT = 0, slow = 1, hudT = 0, mapT = 0, flowT = 0, hintT = 0, hintI = 0;
  let noiseT = 0;
  const enemies = [], bullets = [], shells = [], pickups = [], pending = [], corpses = [], miners = [];
  let flow = null, exitFlow = null;
  let objectiveDone = 0, objectiveTotal = 0, surviveLeft = 0, waveI = 0, bossRef = null;

  // -------------------------------------------------------------------------------------------
  // Player
  // -------------------------------------------------------------------------------------------
  const makeWeapon = (id) => {
    const stats = weaponStats(id, state.weapons[id], state.gear);
    return { id, stats, mag: stats.mag, reserve: stats.reserve, cool: 0, reloadT: 0, dry: false };
  };
  const player = {
    x: level.spawns.player.x, z: level.spawns.player.z, vx: 0, vz: 0, face: Math.PI, aim: Math.PI,
    hp: totals.hp, maxHp: totals.hp, shield: totals.shield, maxShield: totals.shield, sinceHit: 99,
    dashT: 0, dashCd: 0, dashX: 0, dashZ: -1, inv: 0, firedT: 9, stepT: 0,
    dynamite: totals.dynamite, medkits: totals.medkits, cur: 0, dead: false, radius: PLAYER.radius,
    weapons: state.slots.filter(Boolean).map(makeWeapon),
    unit: makeUnit(assets, 'warden', PLAYER.height, 0x2fb5a5),
  };
  player.unit.holder.position.set(player.x, 0, player.z);
  player.unit.setRing(0x8ff5e8, 0.72, 0.9);
  player.unit.addGhost(0x1c6f66);
  player.unit.setGun(player.weapons[0].id);
  player.unit.play('idle', 0);
  own.add(player.unit.holder);

  // -------------------------------------------------------------------------------------------
  // Enemies
  // -------------------------------------------------------------------------------------------
  function spawnEnemy(type, x, z, alerted = false) {
    const def = ENEMIES[type];
    const e = {
      type, def, x, z, vx: 0, vz: 0, face: rnd(0, TAU), aim: 0, radius: def.radius,
      hp: def.hp * mission.hpMul, maxHp: def.hp * mission.hpMul, dead: false,
      state: alerted ? 'combat' : 'idle', home: { x, z }, tx: x, tz: z, wanderT: rnd(1, 5), seenT: 0, alertT: 0,
      restT: rnd(0.6, 1.6), windT: 0, burstLeft: 0, shotT: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: rnd(1, 2.5),
      canSee: false, moved: 0, laser: null, knockX: 0, knockZ: 0,
      unit: makeUnit(assets, def.rig, def.height, 0xb04a3a),
    };
    e.unit.holder.position.set(x, 0, z);
    e.unit.setGun(def.weapon);
    e.unit.play('idle', 0);
    if (e.unit.inst) e.unit.inst.mixer.setTime(rnd(0, 3));
    own.add(e.unit.holder);
    if (alerted) e.unit.setRing(def.ring, def.radius * 1.5);
    if (def.laser) {
      const m = new THREE.Mesh(flatGeo, mats.laser.clone());
      m.visible = false; m.renderOrder = 4;
      own.add(m); e.laser = m;
    }
    if (def.boss) {
      e.boss = { awake: false, mortarT: 5, chargeT: 8, tell: 0, charge: 0, chargeX: 0, chargeZ: 0, stun: 0, summons: 0 };
      bossRef = e;
    }
    enemies.push(e);
    return e;
  }
  for (const s of level.spawns.enemies) spawnEnemy(s.type, s.x, s.z);

  function alert(e, instant = false) {
    if (e.dead || e.state !== 'idle') return;
    e.state = instant ? 'combat' : 'alert';
    e.alertT = instant ? 0 : rnd(0.3, 0.55);
    e.unit.setRing(e.def.ring, e.def.radius * 1.5);
    fx.text(e.x, e.def.height + 0.5, e.z, '!', 'alert');
    sfx('alert', spatial(e.x, e.z, 0.6));
    if (e.boss && !e.boss.awake) wakeBoss(e);
  }
  function makeNoise(x, z, radius) {
    for (const e of enemies) {
      if (e.state !== 'idle' || e.dead) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < radius) alert(e);
    }
  }
  function wakeBoss(e) {
    e.boss.awake = true;
    hud.bossBar(e.def.name, 1);
    hud.toast(`${e.def.name} has seen you`, 'warn');
    sfx('boss');
    ctx.onMusic?.('boss');
  }

  function spatial(x, z, vol = 1) {
    const dx = x - player.x, dz = z - player.z, d = Math.hypot(dx, dz);
    return { vol: vol * clamp(1 - d / 30, 0, 1), pan: clamp((dx * ctx.view.rightX + dz * ctx.view.rightZ) / 16, -1, 1) };
  }

  function enemyFire(e) {
    const def = e.def;
    const m = e.unit.muzzle(V);
    const mx = m.x, mz = m.z;
    const heavy = !!def.laser;
    for (let i = 0; i < (def.pellets || 1); i++) {
      const a = e.aim + (rnd(-1, 1) * def.spread * Math.PI) / 180;
      bullets.push({
        x: mx, z: mz, y: 1.2, dx: Math.sin(a), dz: Math.cos(a), speed: def.bulletSpeed * rnd(0.94, 1.06), dmg: def.dmg * mission.dmgMul,
        left: def.range || def.sight + 4, from: 'e', pierce: 0, hit: null, explode: 0,
        colour: heavy ? 0xff3a2a : 0xff6a3a, len: heavy ? 1.7 : 0.6, width: heavy ? 0.13 : 0.2, glow: heavy ? 1.3 : 1.5,
      });
    }
    fx.muzzle(m.x, m.y, m.z, 0xff9a5a, heavy ? 1.8 : 1.3);
    sfx(heavy || def.pellets ? 'enemy_heavy' : 'enemy_shot', spatial(e.x, e.z, 0.8));
  }

  function moveEnemy(e, dirX, dirZ, speed, dt) {
    // keep a little apart from the others
    let sx = 0, sz = 0;
    for (const o of enemies) {
      if (o === e || o.dead) continue;
      const dx = e.x - o.x, dz = e.z - o.z, d2 = dx * dx + dz * dz, min = e.radius + o.radius + 0.35;
      if (d2 < min * min && d2 > 1e-4) { const d = Math.sqrt(d2); sx += dx / d * (min - d); sz += dz / d * (min - d); }
    }
    const tvx = dirX * speed + sx * 4 + e.knockX, tvz = dirZ * speed + sz * 4 + e.knockZ;
    e.vx += (tvx - e.vx) * Math.min(1, dt * 9); e.vz += (tvz - e.vz) * Math.min(1, dt * 9);
    e.knockX *= Math.max(0, 1 - dt * 9); e.knockZ *= Math.max(0, 1 - dt * 9);
    const ox = e.x, oz = e.z;
    e.x += e.vx * dt; e.z += e.vz * dt;
    level.resolve(e, e.radius);
    e.moved = Math.hypot(e.x - ox, e.z - oz) / Math.max(dt, 1e-4);
  }

  function updateEnemy(e, dt) {
    const def = e.def;
    const dx = player.x - e.x, dz = player.z - e.z, dist = Math.hypot(dx, dz) || 0.001;
    const toPlayer = Math.atan2(dx, dz);
    e.canSee = !player.dead && dist < def.sight && level.clearLine(e.x, e.z, player.x, player.z);
    let dirX = 0, dirZ = 0, speed = 0, wantFace = e.face;

    if (e.state === 'idle') {
      e.wanderT -= dt;
      if (e.wanderT <= 0) {
        e.wanderT = rnd(2.5, 6.5);
        const a = rnd(0, TAU), r = rnd(1, 3.5), tx = e.home.x + Math.cos(a) * r, tz = e.home.z + Math.sin(a) * r;
        if (!level.blocked(tx, tz, e.radius + 0.2) && level.clearLine(e.x, e.z, tx, tz)) { e.tx = tx; e.tz = tz; }
      }
      const wx = e.tx - e.x, wz = e.tz - e.z, wd = Math.hypot(wx, wz);
      if (wd > 0.35 && !def.boss) { dirX = wx / wd; dirZ = wz / wd; speed = def.speed * 0.32; wantFace = Math.atan2(wx, wz); }
      const inCone = Math.abs(angDiff(e.face, toPlayer)) < 1.15;
      if (e.canSee && (dist < 4.2 || inCone)) {
        e.seenT += dt * (dist < 8 ? 3 : 1.5);
        if (e.seenT > 0.45) alert(e);
      } else e.seenT = Math.max(0, e.seenT - dt);
      e.unit.play(speed > 0 ? 'walk' : 'idle', 0.25, 0.9);
    } else if (e.state === 'alert') {
      wantFace = toPlayer;
      e.alertT -= dt;
      if (e.alertT <= 0) {
        e.state = 'combat';
        for (const o of enemies) if (o.state === 'idle' && Math.hypot(o.x - e.x, o.z - e.z) < 9.5) alert(o);
      }
      e.unit.play('shoot', 0.15);
    } else if (def.boss) {
      [dirX, dirZ, speed, wantFace] = bossBrain(e, dt, dist, toPlayer);
    } else {
      // ---- combat ----
      const winding = e.windT > 0, firing = e.burstLeft > 0;
      if (e.canSee) {
        wantFace = toPlayer;
        if (dist > def.far) { dirX = dx / dist; dirZ = dz / dist; speed = def.speed; }
        else if (dist < def.near) { dirX = -dx / dist; dirZ = -dz / dist; speed = def.speed * 0.8; }
        else {
          e.strafeT -= dt;
          if (e.strafeT <= 0 || (e.moved < 0.4 && e.strafeT < 1.2)) { e.strafe *= -1; e.strafeT = rnd(1.2, 2.8); }
          dirX = (dz / dist) * e.strafe; dirZ = (-dx / dist) * e.strafe; speed = def.speed * 0.6;
        }
        if (winding || firing) speed *= def.laser ? 0 : 0.35;
        // aim, wind up, fire a burst, rest
        const lock = def.laser && e.windT > 0 && e.windT < 0.28;
        if (!lock) e.aim = turnTo(e.aim, toPlayer, (def.laser ? 2.6 : 6) * dt);
        const inRange = dist < (def.range || def.sight);
        if (firing) {
          e.shotT -= dt;
          if (e.shotT <= 0) {
            enemyFire(e);
            e.burstLeft--; e.shotT = def.burstGap;
            if (e.burstLeft === 0) e.restT = rnd(def.rest[0], def.rest[1]);
          }
        } else if (winding) {
          e.windT -= dt;
          if (e.windT <= 0) { e.burstLeft = rint(def.burst[0], def.burst[1]); e.shotT = 0; }
        } else if (inRange) {
          e.restT -= dt;
          if (e.restT <= 0) { e.windT = def.windup; if (def.laser) sfx('laser', spatial(e.x, e.z, 0.7)); }
        }
      } else {
        if (winding) { e.windT = 0; e.restT = 0.5; }
        e.burstLeft = 0;
        const d = level.flowDir(flow, e.x, e.z);
        if (d.d < 65535) { dirX = d.x; dirZ = d.z; speed = def.speed; if (speed) wantFace = Math.atan2(d.x, d.z); }
        e.aim = e.face;
      }
      const moving = speed > 0.2 && e.moved > 0.5;
      const fast = def.speed > 3.6;
      if (e.canSee) e.unit.play(moving ? (fast ? 'runShoot' : 'walkShoot') : 'shoot', 0.18, moving ? (fast ? e.moved / 4.6 : e.moved / 1.9) : 1);
      else e.unit.play(moving ? 'run' : 'idle', 0.18, moving ? e.moved / 4.2 : 1);
    }

    moveEnemy(e, dirX, dirZ, speed, dt);
    e.face = turnTo(e.face, wantFace, 8 * dt);
    e.unit.holder.position.set(e.x, 0, e.z);
    e.unit.holder.rotation.y = e.face;
    e.unit.tick(dt);

    if (e.laser) {
      const on = e.windT > 0 && !e.dead;
      e.laser.visible = on;
      if (on) {
        const len = 30, ex = e.x + Math.sin(e.aim) * len, ez = e.z + Math.cos(e.aim) * len;
        const hit = level.raycast(e.x, e.z, ex, ez);
        const l = hit ? hit.t * len : len;
        e.laser.position.set(e.x + Math.sin(e.aim) * l / 2, 1.2, e.z + Math.cos(e.aim) * l / 2);
        e.laser.rotation.y = e.aim;
        const k = 1 - e.windT / def.windup;
        e.laser.scale.set(0.05 + k * 0.1, 1, l);
        e.laser.material.opacity = 0.25 + k * 0.6;
      }
    }
  }

  // The Foreman: walks you down firing bursts, lobs shells where you stand, and charges.
  function bossBrain(e, dt, dist, toPlayer) {
    const def = e.def, b = e.boss;
    const dx = player.x - e.x, dz = player.z - e.z;
    let dirX = 0, dirZ = 0, speed = 0, wantFace = toPlayer;
    const frac = e.hp / e.maxHp;
    if (b.stun > 0) {
      b.stun -= dt;
      e.unit.play('idle', 0.2);
      return [0, 0, 0, e.face];
    }
    if (b.tell > 0) {
      // the tell before a charge: he plants his feet, then goes where you are standing
      b.tell -= dt;
      if (b.tell <= 0) { b.charge = 1.15; b.chargeX = dx / dist; b.chargeZ = dz / dist; }
      e.unit.play('shoot', 0.1);
      return [0, 0, 0, toPlayer];
    }
    if (b.charge > 0) {
      // committed to a straight line
      b.charge -= dt;
      const before = { x: e.x, z: e.z };
      dirX = b.chargeX; dirZ = b.chargeZ; speed = 13.5; wantFace = Math.atan2(dirX, dirZ);
      if (Math.random() < 0.6) fx.puff(e.x, 0.2, e.z, 1, 0x8a6a5a, 1, 0.9, 0.5);
      if (!player.dead && Math.hypot(dx, dz) < e.radius + player.radius + 0.25) {
        damagePlayer(30 * mission.dmgMul, e.x, e.z);
        player.vx += b.chargeX * 14; player.vz += b.chargeZ * 14;
        b.charge = 0;
      } else if (b.charge < 0.75 && e.moved < 3) {          // ran into something solid
        b.charge = 0; b.stun = 1.4;
        fx.shake(0.45); fx.puff(before.x, 0.6, before.z, 10, 0x9a8a7a, 3, 1.2, 0.8);
        sfx('crate', spatial(e.x, e.z, 1));
        fx.text(e.x, def.height + 0.4, e.z, 'Stunned', 'good');
      }
      e.unit.play('runShoot', 0.1, 1.6);
      return [dirX, dirZ, speed, wantFace];
    }
    // reinforcements at two thirds and one third health
    const wantSummons = frac < 0.33 ? 2 : frac < 0.66 ? 1 : 0;
    if (b.summons < wantSummons) {
      b.summons++;
      spawnWave(b.summons === 1 ? ['jackal', 'jackal', 'jackal'] : ['jackal', 'bruiser', 'jackal', 'sharpshooter']);
      hud.toast('Krail calls in his crew', 'warn');
      sfx('whistle');
    }
    b.mortarT -= dt; b.chargeT -= dt;
    if (b.mortarT <= 0 && e.canSee) {
      b.mortarT = rnd(5.2, 7) * (0.6 + frac * 0.4);
      const n = frac < 0.5 ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const lead = i * 0.35;
        const tx = player.x + player.vx * lead + rnd(-1.6, 1.6) * (i ? 1 : 0.2), tz = player.z + player.vz * lead + rnd(-1.6, 1.6) * (i ? 1 : 0.2);
        throwShell(e.x, e.z, tx, tz, { dur: 0.9 + i * 0.16, fuse: 0, radius: 2.7, damage: 30 * mission.dmgMul, from: 'e', height: 5 });
      }
      sfx('shot_launcher', spatial(e.x, e.z, 1));
    }
    if (b.chargeT <= 0 && e.canSee && dist > 5 && e.windT <= 0 && e.burstLeft === 0) {
      b.chargeT = rnd(8, 11) * (0.65 + frac * 0.35);
      b.tell = 0.7; e.vx = 0; e.vz = 0;
      fx.ring(e.x, e.z, 0.6, 3, 0.7, 0xff5a2a, 0.9);
      fx.text(e.x, def.height + 0.5, e.z, '!!', 'alert');
      sfx('boss', spatial(e.x, e.z, 0.9));
      return [0, 0, 0, toPlayer];
    }
    if (e.canSee) {
      if (dist > def.far) { dirX = dx / dist; dirZ = dz / dist; speed = def.speed; }
      else if (dist < def.near) { dirX = -dx / dist; dirZ = -dz / dist; speed = def.speed * 0.6; }
      else { dirX = (dz / dist) * e.strafe; dirZ = (-dx / dist) * e.strafe; speed = def.speed * 0.5; e.strafeT -= dt; if (e.strafeT <= 0) { e.strafe *= -1; e.strafeT = rnd(2, 4); } }
      e.aim = turnTo(e.aim, toPlayer, 3.2 * dt);
      if (e.burstLeft > 0) {
        e.shotT -= dt;
        if (e.shotT <= 0) {
          // a sweeping fan rather than a straight stream
          const keep = e.aim;
          e.aim += (e.burstLeft % 2 ? 1 : -1) * 0.05 * e.burstLeft;
          enemyFire(e);
          e.aim = keep;
          e.burstLeft--; e.shotT = def.burstGap;
          if (e.burstLeft === 0) e.restT = rnd(def.rest[0], def.rest[1]) * (0.6 + frac * 0.4);
        }
        speed *= 0.4;
      } else if (e.windT > 0) {
        e.windT -= dt;
        if (e.windT <= 0) { e.burstLeft = rint(def.burst[0], def.burst[1]) + (frac < 0.5 ? 2 : 0); e.shotT = 0; }
      } else { e.restT -= dt; if (e.restT <= 0) e.windT = def.windup; }
    } else {
      const d = level.flowDir(flow, e.x, e.z);
      if (d.d < 65535) { dirX = d.x; dirZ = d.z; speed = def.speed; wantFace = Math.atan2(d.x, d.z); }
    }
    e.unit.play(speed > 0.2 ? 'walkShoot' : 'shoot', 0.2, 1.1);
    return [dirX, dirZ, speed, wantFace];
  }

  function spawnWave(types) {
    const pts = level.spawns.reinforce.slice().sort((a, b) => Math.hypot(b.x - player.x, b.z - player.z) - Math.hypot(a.x - player.x, a.z - player.z));
    const far = pts.filter((p) => Math.hypot(p.x - player.x, p.z - player.z) > 9);
    const use = far.length ? far : pts;
    if (!use.length) return;
    types.forEach((type, i) => {
      const p = use[(i + ((Math.random() * use.length) | 0)) % use.length];
      const spot = level.openPointNear(p.x + rnd(-1.5, 1.5), p.z + rnd(-1.5, 1.5));
      const e = spawnEnemy(type, spot.x, spot.z, true);
      e.restT = rnd(0.8, 2);
      fx.puff(spot.x, 0.5, spot.z, 6, 0xb9a58a, 2, 1.1, 0.7);
    });
  }

  // -------------------------------------------------------------------------------------------
  // Damage
  // -------------------------------------------------------------------------------------------
  function damagePlayer(amount, fromX, fromZ) {
    if (player.dead || ended || player.inv > 0) return false;
    run.damage += amount;
    player.sinceHit = 0;
    let left = amount;
    if (player.shield > 0) {
      const s = Math.min(player.shield, left);
      player.shield -= s; left -= s;
      sfx('shield');
    }
    if (left > 0) { player.hp -= left; sfx('hurt'); }
    player.unit.flash(0.1);
    fx.shake(0.22 + Math.min(0.3, amount / 80));
    hud.hurt(Math.min(1, amount / 30), Math.atan2(fromX - player.x, fromZ - player.z));
    controls.vibrate(30);
    if (player.hp <= 0) {
      player.hp = 0; player.dead = true;
      corpses.push({ unit: player.unit, t: 0, keep: true });
      finish('failed');
    }
    return true;
  }

  function damageEnemy(e, amount, dirX, dirZ, crit = false) {
    if (e.dead) return;
    e.hp -= amount;
    e.unit.flash();
    fx.text(e.x, e.def.height + 0.2, e.z, String(Math.round(amount)), crit ? 'dmg crit' : 'dmg');
    const push = e.def.boss ? 0 : Math.min(5, amount * 0.09);
    e.knockX += dirX * push; e.knockZ += dirZ * push;
    if (e.state === 'idle') { alert(e, true); for (const o of enemies) if (o.state === 'idle' && Math.hypot(o.x - e.x, o.z - e.z) < 9.5) alert(o); }
    if (e.boss) hud.bossBar(e.def.name, Math.max(0, e.hp / e.maxHp));
    else e.unit.setBar(Math.max(0, e.hp / e.maxHp));
    if (e.hp <= 0) killEnemy(e, dirX, dirZ);
  }

  function killEnemy(e, dirX, dirZ) {
    e.dead = true;
    run.kills++;
    e.unit.setBar(0);
    if (e.unit.ring) e.unit.ring.visible = false;
    if (e.laser) e.laser.visible = false;
    corpses.push({ unit: e.unit, t: 0, keep: false, away: Math.atan2(dirX, dirZ) });
    sfx('die', spatial(e.x, e.z, 0.9));
    dropScrip(e.x, e.z, rint(e.def.scrip[0], e.def.scrip[1]));
    const roll = Math.random();
    if (roll < 0.1) addPickup('health', e.x, e.z);
    else if (roll < 0.24) addPickup('ammo', e.x, e.z);
    if (e.boss) {
      hud.bossBar(null);
      for (let i = 0; i < 5; i++) pending.push({ t: i * 0.22, fn: () => { fx.explosion(e.x + rnd(-1.6, 1.6), e.z + rnd(-1.6, 1.6), 2.4); sfx('explode', { vol: 0.8 }); } });
      for (const o of enemies) if (!o.dead && o !== e) pending.push({ t: rnd(0.3, 1.2), fn: () => damageEnemy(o, 9999, 0, 0) });
    }
  }

  function explode(x, z, radius, damage, owner) {
    fx.explosion(x, z, radius);
    sfx('explode', spatial(x, z, 1.1));
    for (const e of enemies) {
      if (e.dead) continue;
      const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz);
      if (d < radius + e.radius) damageEnemy(e, damage * (1 - 0.55 * clamp(d / radius, 0, 1)) * (owner === 'e' ? 0.5 : 1), dx / (d || 1), dz / (d || 1), true);
    }
    const pd = Math.hypot(player.x - x, player.z - z);
    if (pd < radius + player.radius) {
      const k = owner === 'e' ? 1 : owner === 'p' ? 0.28 : 0.4;
      damagePlayer(damage * k * (1 - 0.6 * clamp(pd / radius, 0, 1)), x, z);
    }
    for (const b of level.breakables) {
      if (b.col.dead) continue;
      if (Math.hypot(b.x - x, b.z - z) < radius + 0.6) pending.push({ t: rnd(0.08, 0.22), fn: () => damageBreakable(b, damage) });
    }
    makeNoise(x, z, 24);
  }

  function damageBreakable(b, amount) {
    if (b.col.dead) return;
    b.hp -= amount;
    if (b.hp > 0) {
      fx.puff(b.x, b.height * 0.6, b.z, 2, b.kind === 'crate' ? 0xb08a5a : 0x8a8078, 1, 0.5, 0.35);
      return;
    }
    level.removeBreakable(b);
    const def = BREAKABLE[b.kind];
    if (b.kind === 'crate') {
      fx.debris(b.x, 0.5, b.z, b.stack ? 16 : 10, 0x9a6a3a);
      fx.puff(b.x, 0.5, b.z, 5, 0xc0a27a, 1.6, 0.9, 0.5);
      sfx('crate', spatial(b.x, b.z, 0.9));
      dropScrip(b.x, b.z, rint(def.scrip[0], def.scrip[1]) * (b.stack ? 2 : 1));
      if (Math.random() < def.loot * (b.stack ? 1.6 : 1)) addPickup(Math.random() < 0.45 ? 'health' : 'ammo', b.x, b.z);
    } else {
      explode(b.x, b.z, def.explode.radius, def.explode.damage, 'world');
      if (b.objective !== undefined) objectiveStep(b.x, b.z);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Pickups
  // -------------------------------------------------------------------------------------------
  const PICK = {
    health: { model: 'medkit', size: 0.78, glow: 0xff5a4a, float: true },
    ammo: { model: 'ammo', size: 0.8, glow: 0x9adf6a, float: true },
    relic: { model: 'relic', size: 0.85, glow: 0xffd24a, float: true, spin: 2.2 },
    box: { model: 'strongbox', size: 1.15, glow: 0x7ad8ff, float: false },
  };
  function addPickup(kind, x, z, extra = {}) {
    if (kind !== 'coin' && level.blocked(x, z, 0.4)) ({ x, z } = level.openPointNear(x, z));    // never inside a prop
    const p = { kind, x, z, y: 0, vx: 0, vz: 0, vy: 0, t: rnd(0, 3), age: 0, mesh: null, glow: null, ...extra };
    if (kind === 'coin') {
      p.mesh = new THREE.Mesh(coinGeo, mats.coin);
      p.y = 0.5;
    } else {
      const def = PICK[kind], model = assets.models?.[def.model];
      if (!pickupMats.has(kind)) pickupMats.set(kind, new THREE.MeshLambertMaterial({ map: model?.map || null, color: model ? 0xffffff : def.glow, emissive: 0x241a10 }));
      p.mesh = new THREE.Mesh(model?.geometry || new THREE.BoxGeometry(0.6, 0.6, 0.6), pickupMats.get(kind));
      p.mesh.scale.setScalar(def.size);
      p.glow = new THREE.Mesh(flatGeo, new THREE.MeshBasicMaterial({ map: sprites.pool, color: def.glow, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      p.glow.position.set(x, 0.05, z); p.glow.scale.setScalar(kind === 'relic' || kind === 'box' ? 3.6 : 2.4); p.glow.renderOrder = 2;
      own.add(p.glow);
      if (kind !== 'health' && kind !== 'ammo') { /* placed by the map: stays put */ } else {
        const a = rnd(0, TAU); p.vx = Math.cos(a) * 2; p.vz = Math.sin(a) * 2;
      }
    }
    p.mesh.castShadow = true;
    p.mesh.position.set(x, p.y, z);
    own.add(p.mesh);
    pickups.push(p);
    return p;
  }
  function dropScrip(x, z, amount) {
    const coins = clamp(Math.round(amount / 3), 1, 7);
    for (let i = 0; i < coins; i++) {
      const a = rnd(0, TAU), sp = rnd(2, 5);
      addPickup('coin', x, z, { vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(4, 7), value: amount / coins });
    }
  }
  function removePickup(i) {
    const p = pickups[i];
    own.remove(p.mesh);
    if (p.glow) { own.remove(p.glow); p.glow.material.dispose(); }
    pickups[i] = pickups[pickups.length - 1]; pickups.pop();
  }
  function updatePickups(dt) {
    const magnet = PLAYER.magnetRadius * totals.magnet;
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.t += dt; p.age += dt;
      const dx = player.x - p.x, dz = player.z - p.z, d = Math.hypot(dx, dz);
      if (p.kind === 'coin') {
        p.vy -= 22 * dt; p.y += p.vy * dt;
        if (p.y < 0.28) { p.y = 0.28; p.vy = Math.abs(p.vy) > 1.5 ? -p.vy * 0.4 : 0; p.vx *= 0.82; p.vz *= 0.82; }
        if (p.age > 0.45 && d < magnet && !player.dead) {
          const pull = 16 * (1.2 - d / magnet);
          p.vx += (dx / (d || 1)) * pull * dt * 8; p.vz += (dz / (d || 1)) * pull * dt * 8;
          p.vx *= 0.9; p.vz *= 0.9;
        }
        const np = { x: p.x + p.vx * dt, z: p.z + p.vz * dt };
        if (p.age < 0.45 || d > magnet) level.resolve(np, 0.15);
        p.x = np.x; p.z = np.z;
        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.rotation.y = p.t * 6;
      } else {
        const def = PICK[p.kind];
        if (p.vx || p.vz) {
          const np = { x: p.x + p.vx * dt, z: p.z + p.vz * dt };
          level.resolve(np, 0.35);
          p.x = np.x; p.z = np.z; p.vx *= Math.max(0, 1 - dt * 5); p.vz *= Math.max(0, 1 - dt * 5);
          if (Math.hypot(p.vx, p.vz) < 0.1) { p.vx = 0; p.vz = 0; }
          p.glow.position.set(p.x, 0.05, p.z);
        }
        p.mesh.position.set(p.x, def.float ? 0.55 + Math.sin(p.t * 2.4) * 0.12 : 0, p.z);
        if (def.float) p.mesh.rotation.y = p.t * (def.spin || 1.1);
        p.glow.material.opacity = 0.4 + 0.2 * Math.sin(p.t * 3);
        if ((p.kind === 'relic' || p.kind === 'box') && Math.random() < dt * 5) fx.glint(p.x, 0.4, p.z, def.glow);
      }
      if (player.dead || ended) continue;
      if (d < (p.kind === 'coin' ? 0.95 : PLAYER.pickupRadius) && p.age > 0.25 && collect(p)) removePickup(i);
    }
  }
  function collect(p) {
    switch (p.kind) {
      case 'coin': {
        const v = p.value * scripMult;
        run.scrip += v;
        sfx('coin', { vol: 0.5 });
        return true;
      }
      case 'health':
        if (player.hp >= player.maxHp) return false;
        player.hp = Math.min(player.maxHp, player.hp + 35);
        fx.burst(p.x, 0.8, p.z, 0xff7a6a, 10); fx.text(p.x, 1.6, p.z, '+35', 'heal');
        sfx('heal');
        return true;
      case 'ammo': {
        let any = false;
        for (const w of player.weapons) {
          if (w.reserve === Infinity || w.reserve >= w.stats.reserve) continue;
          w.reserve = Math.min(w.stats.reserve, w.reserve + Math.ceil(w.stats.reserve * 0.4)); any = true;
        }
        if (!any) return false;
        fx.burst(p.x, 0.8, p.z, 0xb8f07a, 10); fx.text(p.x, 1.6, p.z, 'Rounds', 'good');
        sfx('pickup');
        return true;
      }
      case 'relic': {
        const fresh = save.foundRelic(mission.id, p.index);
        run.relics++;
        const have = save.relicsOf(mission.id).filter(Boolean).length;
        fx.burst(p.x, 1, p.z, 0xffd24a, 26); fx.ring(p.x, p.z, 0.4, 2.6, 0.6, 0xffd24a, 0.9);
        fx.text(p.x, 1.9, p.z, `Medallion ${have}/3`, 'gold big');
        if (fresh) hud.toast(`Medallion found. +40 scrip`, 'gold');
        sfx('relic');
        hud.setRelics(save.relicsOf(mission.id));
        return true;
      }
      case 'box':
        fx.burst(p.x, 0.8, p.z, 0x9ae4ff, 20); fx.ring(p.x, p.z, 0.4, 2.4, 0.5, 0x9ae4ff, 0.9);
        sfx('pickup');
        objectiveStep(p.x, p.z);
        return true;
      default: return true;
    }
  }

  // map-placed pickups
  const foundBefore = save.relicsOf(mission.id);
  for (const r of level.spawns.relics) if (!foundBefore[r.index]) addPickup('relic', r.x, r.z, { index: r.index });
  for (const s of level.spawns.health) addPickup('health', s.x, s.z, { vx: 0, vz: 0 });
  for (const s of level.spawns.ammo) addPickup('ammo', s.x, s.z, { vx: 0, vz: 0 });
  for (const s of level.spawns.stashes) pending.push({ t: 0, fn: () => { for (let i = 0; i < 4; i++) addPickup('coin', s.x + rnd(-0.8, 0.8), s.z + rnd(-0.8, 0.8), { value: rint(6, 11), vy: 0, age: 1 }); } });

  // -------------------------------------------------------------------------------------------
  // Objectives
  // -------------------------------------------------------------------------------------------
  const kind = mission.objective.kind;
  if (kind === 'collect') { for (const o of level.spawns.objectives) addPickup('box', o.x, o.z); objectiveTotal = level.spawns.objectives.length; }
  if (kind === 'destroy') objectiveTotal = level.spawns.objectives.length;
  if (kind === 'rescue') {
    objectiveTotal = level.spawns.objectives.length;
    for (const o of level.spawns.objectives) {
      const unit = makeUnit(assets, 'miner', 1.9, 0xe0c040);
      unit.holder.position.set(o.x, 0, o.z); unit.holder.rotation.y = rnd(0, TAU);
      unit.play('idle', 0); unit.setRing(0xffd24a, 0.4, 0.9);
      own.add(unit.holder);
      miners.push({ x: o.x, z: o.z, unit, state: 'tied', prog: 0, face: unit.holder.rotation.y, radius: 0.4 });
    }
  }
  if (kind === 'survive') surviveLeft = mission.objective.seconds;
  if (kind === 'clear') objectiveTotal = enemies.length;

  // the signal flare that ends the mission
  const flare = new THREE.Group();
  {
    const ring = new THREE.Mesh(flatGeo, new THREE.MeshBasicMaterial({ map: sprites.dashed, color: 0x6dffa0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    ring.scale.setScalar(4.2); ring.position.y = 0.06; ring.renderOrder = 3;
    const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: sprites.glow, color: 0x6dffa0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    beam.scale.set(1.6, 7, 1); beam.position.y = 3.2;
    flare.add(ring, beam);
    flare.userData = { ring };
    flare.visible = false;
    if (level.spawns.exit) flare.position.set(level.spawns.exit.x, 0, level.spawns.exit.z);
    own.add(flare);
  }

  function objectiveStep(x, z) {
    objectiveDone++;
    fx.text(x, 2.2, z, `${objectiveDone}/${objectiveTotal}`, 'good big');
    if (objectiveDone >= objectiveTotal) openExit(true);
    refreshObjective();
  }
  function openExit(withAmbush) {
    if (phase !== 'main') return;
    if (!level.spawns.exit) { finish('done'); return; }
    phase = 'exit';
    flare.visible = true;
    level.lights.push({ x: flare.position.x, y: 1.6, z: flare.position.z, color: 0x55ff99, radius: 11, power: 1.3, flicker: 0.25 });
    sfx('whistle');
    if (withAmbush && mission.ambush) { hud.toast(mission.ambush.text, 'warn'); spawnWave(mission.ambush.wave); }
    else hud.toast(mission.exitText || 'All clear. Get to the signal flare.', 'good');
    exitFlow = level.flowField(flare.position.x, flare.position.z);
    refreshObjective();
  }
  function refreshObjective() {
    if (phase === 'exit') { hud.setObjective('Reach the signal flare', ''); return; }
    const o = mission.objective;
    if (kind === 'clear') hud.setObjective(o.text, `${enemies.filter((e) => e.dead).length}/${objectiveTotal}`);
    else if (kind === 'survive') hud.setObjective(o.text, '');
    else if (kind === 'boss') hud.setObjective(o.text, '');
    else hud.setObjective(o.text, `${objectiveDone}/${objectiveTotal}`);
  }

  function finish(result) {
    if (ended) return;
    ended = true; phase = result; endT = result === 'done' ? 1.5 : 1.9; slow = 0.4;
    controls.setEnabled(false);
    if (result === 'done') {
      // scrip still lying on the ground is swept up with the win
      for (let i = pickups.length - 1; i >= 0; i--) if (pickups[i].kind === 'coin') { run.scrip += pickups[i].value * scripMult; removePickup(i); }
      sfx('win');
    } else sfx('lose');
  }

  // -------------------------------------------------------------------------------------------
  // Shooting
  // -------------------------------------------------------------------------------------------
  function throwShell(x0, z0, x1, z1, o) {
    const mesh = new THREE.Mesh(stickGeo, mats.stick);
    mesh.castShadow = true;
    own.add(mesh);
    const s = { x0, z0, x1, z1, t: 0, dur: o.dur, fuse: o.fuse, radius: o.radius, damage: o.damage, from: o.from, height: o.height || 2.4, mesh, landed: false };
    s.mark = fx.danger(x1, z1, o.radius, o.dur + o.fuse);
    shells.push(s);
  }

  function startReload(w) {
    if (w.reloadT > 0 || w.mag >= w.stats.mag || w.reserve <= 0) return;
    w.reloadT = w.stats.reload;
    sfx('reload', { vol: 0.8 });
  }

  function playerFire() {
    const w = player.weapons[player.cur];
    if (w.reloadT > 0 || w.cool > 0) return;
    if (w.mag <= 0) {
      if (w.reserve > 0) startReload(w); else if (!w.dry) { w.dry = true; sfx('empty'); hud.toast('Out of rounds. Swap weapons.', 'warn'); }
      return;
    }
    const st = w.stats;
    w.mag--; w.cool = 1 / st.rate; player.firedT = 0; run.shots++;
    const m = player.unit.muzzle(V);
    let mx = m.x, mz = m.z;
    const my = m.y;
    // do not let the muzzle poke through a wall the player is pressed against
    const block = level.raycast(player.x, player.z, mx, mz);
    if (block) {
      fx.sparks(block.x, 1.2, block.z, -Math.sin(player.aim), -Math.cos(player.aim), 4);
      if (block.col?.breakable) damageBreakable(block.col.breakable, st.dmg * st.pellets);
      mx = player.x; mz = player.z;
      if (!st.explode) { sfx(st.sound, { vol: 0.9 }); return; }
    }
    for (let i = 0; i < st.pellets; i++) {
      const a = player.aim + (rnd(-1, 1) * st.spread * Math.PI) / 180;
      bullets.push({
        x: mx, z: mz, y: 1.22, dx: Math.sin(a), dz: Math.cos(a), speed: st.speed * rnd(0.95, 1.05), dmg: st.dmg * totals.damageMul,
        left: st.range * (st.pellets > 1 ? rnd(0.8, 1) : 1), from: 'p', pierce: st.pierce || 0, hit: null, explode: st.explode || 0,
        colour: st.tracer, len: st.explode ? 0.5 : (st.pellets > 1 ? 0.9 : 1.7), width: st.explode ? 0.3 : 0.085, glow: st.explode ? 1.6 : 0.75,
      });
    }
    fx.muzzle(m.x, my, m.z, st.tracer, 1.2 + st.kick);
    fx.shake(st.kick * 0.22);
    sfx(st.sound, { vol: 0.9 });
    // recoil nudges the shooter back a touch
    player.vx -= Math.sin(player.aim) * st.kick * 2.4; player.vz -= Math.cos(player.aim) * st.kick * 2.4;
    if (noiseT <= 0) { makeNoise(player.x, player.z, 15); noiseT = 0.3; }
    if (w.mag === 0 && w.reserve > 0) pending.push({ t: 0.25, fn: () => { if (player.weapons[player.cur] === w) startReload(w); } });
    controls.vibrate(8);
  }

  function segHit(b, cx, cz, r, limit) {
    const fx_ = cx - b.x, fz_ = cz - b.z;
    const t = fx_ * b.dx + fz_ * b.dz;
    const d2 = fx_ * fx_ + fz_ * fz_ - t * t;
    if (d2 > r * r) return null;
    const half = Math.sqrt(r * r - d2);
    if (t + half < 0 || t - half > limit) return null;
    return Math.max(0, t - half);
  }

  function updateBullets(dt) {
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      const step = Math.min(b.speed * dt, b.left);
      const nx = b.x + b.dx * step, nz = b.z + b.dz * step;
      const wall = level.raycast(b.x, b.z, nx, nz);
      let limit = wall ? wall.t * step : step;
      let gone = false, ex = nx, ez = nz;
      if (b.from === 'p') {
        for (let guard = 0; guard < 6; guard++) {
          let best = null, bt = limit;
          for (const e of enemies) {
            if (e.dead || (b.hit && b.hit.includes(e))) continue;
            const t = segHit(b, e.x, e.z, e.radius + 0.16, limit);
            if (t !== null && t <= bt) { bt = t; best = e; }
          }
          if (!best) break;
          ex = b.x + b.dx * bt; ez = b.z + b.dz * bt;
          if (b.explode) { gone = true; break; }
          damageEnemy(best, b.dmg, b.dx, b.dz, b.dmg > 60);
          fx.sparks(ex, 1.2, ez, -b.dx, -b.dz, 4, 0xffe0a0);
          fx.puff(ex, 1.2, ez, 2, 0x9a3a2a, 1.2, 0.4, 0.35);
          sfx('hit', spatial(ex, ez, 0.7));
          if (b.pierce > 0) { b.pierce--; (b.hit ||= []).push(best); b.dmg *= 0.85; } else { gone = true; break; }
        }
      } else if (!player.dead) {
        const t = segHit(b, player.x, player.z, player.radius + 0.08, limit);
        if (t !== null && player.inv <= 0) {
          ex = b.x + b.dx * t; ez = b.z + b.dz * t;
          damagePlayer(b.dmg, b.x - b.dx * 5, b.z - b.dz * 5);
          fx.sparks(ex, 1.2, ez, -b.dx, -b.dz, 5, 0xff9a6a);
          gone = true;
        }
      }
      if (!gone && wall) {
        ex = wall.x; ez = wall.z; gone = true;
        if (!b.explode) {
          fx.sparks(ex, b.y, ez, -b.dx, -b.dz, 3, b.from === 'p' ? 0xffd27a : 0xff8a5a);
          fx.puff(ex, b.y, ez, 1, 0xc9a777, 0.8, 0.4, 0.3);
          if (b.from === 'p' && Math.random() < 0.4) sfx('wall', spatial(ex, ez, 0.5));
          if (wall.col?.breakable) damageBreakable(wall.col.breakable, b.dmg);
        }
      }
      b.x = nx; b.z = nz; b.left -= step;
      if (!gone && b.left <= 0) { gone = true; ex = nx; ez = nz; }
      if (gone) {
        if (b.explode) explode(ex, ez, b.explode, b.dmg, 'p');
        bullets[i] = bullets[bullets.length - 1]; bullets.pop();
      }
    }
    fx.drawBullets(bullets);
  }

  function updateShells(dt) {
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i];
      s.t += dt;
      if (!s.landed) {
        const k = Math.min(1, s.t / s.dur);
        s.mesh.position.set(s.x0 + (s.x1 - s.x0) * k, 1 + Math.sin(k * Math.PI) * s.height - k * 0.8, s.z0 + (s.z1 - s.z0) * k);
        s.mesh.rotation.x += dt * 9; s.mesh.rotation.z += dt * 5;
        if (Math.random() < dt * 30) fx.glint(s.mesh.position.x, s.mesh.position.y, s.mesh.position.z, 0xffc060);
        if (k >= 1) { s.landed = true; s.t = 0; if (s.fuse > 0) sfx('fuse', spatial(s.x1, s.z1, 0.7)); }
      } else if (Math.random() < dt * 40) fx.sparks(s.x1, 0.3, s.z1, rnd(-1, 1), rnd(-1, 1), 1, 0xffd27a);
      if (s.landed && s.t >= s.fuse) {
        own.remove(s.mesh);
        if (s.mark) s.mark.mesh.visible = false;
        explode(s.x1, s.z1, s.radius, s.damage, s.from);
        shells[i] = shells[shells.length - 1]; shells.pop();
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Player update
  // -------------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.2), ndc = new THREE.Vector2();
  let softTarget = null;

  function pickAssist(angle, cone, range) {
    let best = null, score = cone;
    for (const e of enemies) {
      if (e.dead) continue;
      const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz);
      if (d > range) continue;
      const off = Math.abs(angDiff(angle, Math.atan2(dx, dz)));
      const s = off + d * 0.004;
      if (s < score && level.clearLine(player.x, player.z, e.x, e.z)) { score = s; best = e; }
    }
    return best;
  }

  function updatePlayer(dt) {
    const c = controls.poll();
    const view = ctx.view;
    const p = player;
    p.sinceHit += dt; p.firedT += dt; p.inv -= dt; p.dashCd -= dt; noiseT -= dt;
    if (p.dead) { p.unit.tick(dt); return; }

    // movement
    const mx = view.rightX * c.move.x + view.fwdX * -c.move.y, mz = view.rightZ * c.move.x + view.fwdZ * -c.move.y;
    const mlen = Math.hypot(mx, mz);
    const speed = PLAYER.speed * totals.speedMul;
    if (controls.take('dash') && p.dashCd <= 0 && !ended) {
      const dirX = mlen > 0.2 ? mx / mlen : Math.sin(p.face), dirZ = mlen > 0.2 ? mz / mlen : Math.cos(p.face);
      p.dashT = PLAYER.dashTime; p.dashCd = totals.dashCooldown; p.inv = PLAYER.dashTime + 0.1; p.dashX = dirX; p.dashZ = dirZ;
      sfx('dash'); fx.puff(p.x, 0.3, p.z, 6, 0xd9c09a, 2, 0.8, 0.45);
    }
    if (p.dashT > 0) {
      p.dashT -= dt;
      p.vx = p.dashX * PLAYER.dashSpeed; p.vz = p.dashZ * PLAYER.dashSpeed;
      if (Math.random() < 0.7) fx.puff(p.x, 0.25, p.z, 1, 0xd9c09a, 0.6, 0.7, 0.35);
    } else {
      const k = Math.min(1, dt * 13);
      p.vx += (mx * speed - p.vx) * k; p.vz += (mz * speed - p.vz) * k;
    }
    p.x += p.vx * dt; p.z += p.vz * dt;
    level.resolve(p, p.radius);
    for (const m of miners) {              // do not walk through the miners
      const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz), min = p.radius + m.radius;
      if (d < min && d > 1e-4) { p.x = m.x + dx / d * min; p.z = m.z + dz / d * min; }
    }
    const moving = Math.hypot(p.vx, p.vz) > 1;
    if (moving && p.dashT <= 0) { p.stepT -= dt; if (p.stepT <= 0) { p.stepT = 0.3; sfx('step', { vol: 0.5 }); } }

    // aiming
    let aiming = false, target = p.face;
    if (c.aim.active) {
      aiming = true;
      let a = Math.atan2(view.rightX * c.aim.x + view.fwdX * -c.aim.y, view.rightZ * c.aim.x + view.fwdZ * -c.aim.y);
      const w = p.weapons[p.cur].stats;
      const e = pickAssist(a, 0.3, w.range + 2);
      if (e) a += angDiff(a, Math.atan2(e.x - p.x, e.z - p.z)) * 0.85;
      target = a;
    } else if (c.mouse.seen && !c.touch) {
      aiming = true;
      ndc.set((c.mouse.x / view.width) * 2 - 1, -(c.mouse.y / view.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(plane, V2)) target = Math.atan2(V2.x - p.x, V2.z - p.z);
    } else {
      // no aim input: look where you walk, or at a Jackal that has seen you
      softTarget = softTarget && !softTarget.dead && softTarget.state !== 'idle' && Math.hypot(softTarget.x - p.x, softTarget.z - p.z) < 13 ? softTarget : null;
      if (!softTarget) softTarget = enemies.find((e) => !e.dead && e.state !== 'idle' && e.canSee && Math.hypot(e.x - p.x, e.z - p.z) < 12) || null;
      if (softTarget) target = Math.atan2(softTarget.x - p.x, softTarget.z - p.z);
      else if (mlen > 0.25) target = Math.atan2(mx, mz);
    }
    p.face = turnTo(p.face, target, (aiming ? 16 : 10) * dt);
    p.aim = aiming ? target : p.face;

    // weapons
    const w = p.weapons[p.cur];
    w.cool -= dt;
    if (w.reloadT > 0) {
      w.reloadT -= dt;
      if (w.reloadT <= 0) {
        const take = Math.min(w.stats.mag - w.mag, w.reserve);
        w.mag += take; if (w.reserve !== Infinity) w.reserve -= take;
        w.reloadT = 0; w.dry = false;
      }
    }
    if (!ended) {
      if (c.fire) playerFire();
      if (controls.take('reload')) startReload(w);
      if (controls.take('swap') && p.weapons.length > 1) {
        w.reloadT = 0;
        p.cur = (p.cur + 1) % p.weapons.length;
        p.unit.setGun(p.weapons[p.cur].id);
        p.weapons[p.cur].cool = Math.max(p.weapons[p.cur].cool, 0.25);
        sfx('reload', { vol: 0.6, rate: 1.3 });
        hud.setWeapon(null);
      }
      if (controls.take('dynamite')) {
        if (p.dynamite > 0) {
          p.dynamite--;
          const d = PLAYER.dynamite;
          const e = pickAssist(p.aim, 0.35, d.range + 1);
          let range = e ? Math.min(d.range, Math.hypot(e.x - p.x, e.z - p.z)) : d.range;
          const a = e ? Math.atan2(e.x - p.x, e.z - p.z) : p.aim;
          const hit = level.raycast(p.x, p.z, p.x + Math.sin(a) * range, p.z + Math.cos(a) * range);
          if (hit) range = Math.max(0.6, hit.t * range - 0.5);
          throwShell(p.x, p.z, p.x + Math.sin(a) * range, p.z + Math.cos(a) * range, { dur: 0.5, fuse: d.fuse, radius: d.radius, damage: d.damage, from: 'p' });
          sfx('dash', { vol: 0.6, rate: 1.4 });
        } else sfx('empty');
      }
      if (controls.take('medkit')) {
        if (p.medkits > 0 && p.hp < p.maxHp) {
          p.medkits--; run.medkits++;
          const heal = Math.round(p.maxHp * PLAYER.medkitHeal);
          p.hp = Math.min(p.maxHp, p.hp + heal);
          fx.burst(p.x, 1, p.z, 0x7dffb0, 16); fx.text(p.x, 2.2, p.z, `+${heal}`, 'heal');
          sfx('heal');
        } else sfx('empty');
      }
      if (controls.take('pause')) ctx.onPause?.();
    }
    // the vest recharges once nothing has hit you for a moment
    if (p.maxShield > 0 && p.sinceHit > PLAYER.shieldDelay && p.shield < p.maxShield) p.shield = Math.min(p.maxShield, p.shield + PLAYER.shieldRate * dt);

    const ready = aiming || p.firedT < 1.1 || !!softTarget;
    if (moving) p.unit.play(ready ? 'runShoot' : 'run', 0.14, clamp(Math.hypot(p.vx, p.vz) / 4.9, 0.6, 1.6));
    else p.unit.play(ready ? 'shoot' : 'idle', 0.2);
    p.unit.holder.position.set(p.x, 0, p.z);
    p.unit.holder.rotation.y = p.face;
    p.unit.tick(dt);
  }

  // -------------------------------------------------------------------------------------------
  // Miners
  // -------------------------------------------------------------------------------------------
  function updateMiners(dt) {
    for (const m of miners) {
      if (m.state === 'tied') {
        const d = Math.hypot(player.x - m.x, player.z - m.z);
        if (d < 2.3 && !player.dead) {
          m.prog += dt / 1.8;
          if (Math.random() < dt * 10) fx.glint(m.x, 1, m.z, 0xffe08a);
        } else m.prog = Math.max(0, m.prog - dt * 0.5);
        m.unit.ring.scale.setScalar(0.8 + m.prog * 2.6);
        m.unit.ring.material.opacity = 0.6 + 0.3 * Math.sin(run.time * 6);
        if (m.prog >= 1) {
          m.state = 'free';
          m.unit.ring.visible = false;
          fx.burst(m.x, 1, m.z, 0xffe08a, 18);
          fx.text(m.x, 2.2, m.z, 'Free!', 'good big');
          sfx('pickup');
          objectiveStep(m.x, m.z);
        }
      } else if (m.state === 'free' && exitFlow) {
        const d = level.flowDir(exitFlow, m.x, m.z);
        if (d.d <= 2) { m.state = 'safe'; m.unit.play('idle', 0.3); } else {
          m.x += d.x * 4.4 * dt; m.z += d.z * 4.4 * dt;
          level.resolve(m, m.radius);
          m.face = turnTo(m.face, Math.atan2(d.x, d.z), 10 * dt);
          m.unit.play('run', 0.2, 1);
        }
      } else if (m.state === 'free') {
        // waiting for the others: jog on the spot behind the player
        m.unit.play('idle', 0.3);
      }
      m.unit.holder.position.set(m.x, 0, m.z);
      m.unit.holder.rotation.y = m.face;
      m.unit.tick(dt);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Bodies
  // -------------------------------------------------------------------------------------------
  function updateCorpses(dt) {
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i];
      c.t += dt;
      const h = c.unit.holder;
      const k = Math.min(1, c.t / 0.32);
      h.rotation.x = -k * k * 1.48;                       // fall onto the back
      if (c.away !== undefined && c.t < 0.3) { h.rotation.y = turnTo(h.rotation.y, c.away + Math.PI, dt * 10); }
      c.unit.tick(dt * Math.max(0, 1 - c.t * 3));
      if (c.keep) continue;
      if (c.t > 2.4) {
        const a = 1 - (c.t - 2.4) / 0.7;
        c.unit.setOpacity(Math.max(0, a));
        h.position.y = -(c.t - 2.4) * 0.5;
        if (a <= 0) { c.unit.dispose(); corpses[i] = corpses[corpses.length - 1]; corpses.pop(); }
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // HUD
  // -------------------------------------------------------------------------------------------
  const HINTS_TOUCH = ['Left thumb moves. Right thumb aims and fires.', 'Shoot crates for scrip. Red barrels blow up.', 'Three medallions are hidden on every map.'];
  const HINTS_KEYS = ['WASD to move. Aim with the mouse, hold the button to fire.', 'Space dashes. R reloads. G throws dynamite. E uses a medkit.', 'Three medallions are hidden on every map.'];

  function targetsForArrow() {
    const list = [];
    if (phase === 'exit') list.push(flare.position);
    else if (kind === 'collect') { for (const p of pickups) if (p.kind === 'box') list.push(p); }
    else if (kind === 'destroy') { for (const b of level.breakables) if (b.objective !== undefined && !b.col.dead) list.push(b); }
    else if (kind === 'rescue') { for (const m of miners) if (m.state === 'tied') list.push(m); }
    else if (kind === 'boss' && bossRef && !bossRef.dead) list.push(bossRef);
    else if (kind === 'clear') { const alive = enemies.filter((e) => !e.dead); if (alive.length <= 3) list.push(...alive); }
    return list;
  }

  function updateHud(dt) {
    hudT -= dt; mapT -= dt;
    const p = player, w = p.weapons[p.cur];
    hud.setHealth(p.hp, p.maxHp, p.shield, p.maxShield);
    hud.setWeapon({ id: w.id, name: w.stats.name, mag: w.mag, magMax: w.stats.mag, reserve: w.reserve, reload: w.reloadT > 0 ? 1 - w.reloadT / w.stats.reload : -1, other: p.weapons.length > 1 ? p.weapons[1 - p.cur].id : null });
    hud.setCounts(p.dynamite, p.medkits, clamp(1 - p.dashCd / totals.dashCooldown, 0, 1));
    hud.setScrip(Math.round(run.scrip));
    if (hudT <= 0) {
      hudT = 0.2;
      if (kind === 'clear' && phase === 'main') refreshObjective();
      if (kind === 'survive' && phase === 'main') hud.setTimer(surviveLeft);
      // arrow to the nearest thing that matters
      const list = targetsForArrow();
      let best = null, bd = Infinity;
      for (const t of list) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (d < bd) { bd = d; best = t; } }
      if (best) {
        V.set(best.x, 1, best.z).project(camera);
        const off = Math.abs(V.x) > 0.86 || Math.abs(V.y) > 0.8;
        hud.setArrow(off, Math.atan2(V.x, V.y), Math.round(bd / 2) * 2, phase === 'exit' ? 'exit' : 'goal');
      } else hud.setArrow(false);
    }
    if (mapT <= 0) {
      mapT = 0.12;
      hud.drawMap(level, p, enemies, targetsForArrow(), phase === 'exit' ? flare.position : null, pickups);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------
  flow = level.flowField(player.x, player.z);
  refreshObjective();
  hud.setRelics(save.relicsOf(mission.id));
  hud.bossBar(null);
  hud.setTimer(kind === 'survive' ? surviveLeft : null);
  hud.setArrow(false);
  controls.setEnabled(true);

  const api = {
    mission, level, player, enemies, run, pickups, miners, bullets,
    get phase() { return phase; },
    get ended() { return ended; },
    /** Where the camera should look. */
    focus(out) {
      const p = player;
      const lead = p.dead ? 0 : 1.6;
      return out.set(p.x + Math.sin(p.aim) * lead, 0, p.z + Math.cos(p.aim) * lead);
    },

    update(rawDt) {
      const dt = rawDt * slow;
      if (!ended) run.time += dt;

      // mission clocks
      if (!ended && phase === 'main') {
        if (kind === 'survive') {
          const elapsed = mission.objective.seconds - surviveLeft;
          while (waveI < mission.waves.length && elapsed >= mission.waves[waveI].at) { spawnWave(mission.waves[waveI].wave); waveI++; hud.toast(`Wave ${waveI} of ${mission.waves.length}`, 'warn'); }
          surviveLeft -= dt;
          if (surviveLeft <= 0) { surviveLeft = 0; hud.setTimer(null); openExit(false); }
        } else if (kind === 'clear') {
          if (enemies.every((e) => e.dead)) openExit(false);
        } else if (kind === 'boss') {
          if (bossRef && bossRef.dead) { pending.push({ t: 1.3, fn: () => finish('done') }); phase = 'bossdown'; }
          else if (bossRef && !bossRef.boss.awake && Math.hypot(bossRef.x - player.x, bossRef.z - player.z) < 19) { bossRef.state = 'combat'; bossRef.unit.setRing(bossRef.def.ring, bossRef.def.radius * 1.5); wakeBoss(bossRef); }
        }
      }
      if (!ended && phase === 'exit' && !player.dead) {
        flare.userData.ring.rotation.y += dt * 0.8;
        if (Math.random() < dt * 12) fx.puff(flare.position.x + rnd(-0.3, 0.3), 0.4, flare.position.z + rnd(-0.3, 0.3), 1, 0x7dffb0, 0.4, 1.1, 1.6, 2.4);
        if (Math.hypot(player.x - flare.position.x, player.z - flare.position.z) < 1.9) finish('done');
      }
      if (mission.tutorial && state.opts.hints && hintI < 3 && !ended) {
        hintT -= dt;
        if (hintT <= 0) { hud.toast((controls.touch || 'ontouchstart' in window ? HINTS_TOUCH : HINTS_KEYS)[hintI++], 'hint'); hintT = 7; }
      }

      updatePlayer(dt);
      flowT -= dt;
      if (flowT <= 0) { flowT = 0.3; level.flowField(player.x, player.z, flow); }
      for (const e of enemies) if (!e.dead) updateEnemy(e, dt);
      updateMiners(dt);
      updateBullets(dt);
      updateShells(dt);
      updatePickups(dt);
      for (let i = pending.length - 1; i >= 0; i--) {
        pending[i].t -= dt;
        if (pending[i].t <= 0) { const fn = pending[i].fn; pending[i] = pending[pending.length - 1]; pending.pop(); fn(); }
      }
      updateCorpses(dt);
      for (const f of level.fires) {
        const k = 0.85 + 0.15 * Math.sin(run.time * 11 + f.seed) + 0.1 * Math.sin(run.time * 23 + f.seed * 2);
        f.flame.scale.set(1.4 * k, 1.9 * (1.1 - (k - 0.85)), 1);
        if (Math.random() < dt * 6) fx.sparks(f.x, 0.6, f.z, rnd(-1, 1), rnd(-1, 1), 1, 0xffa040);
      }
      updateHud(dt);

      if (ended) {
        endT -= rawDt;
        if (endT <= 0 && !api.reported) {
          api.reported = true;
          ctx.onEnd({ result: phase === 'failed' ? 'failed' : 'done', mission, run: { ...run, star2: star2Met() } });
        }
      }
    },

    dispose() {
      controls.setEnabled(false);
      for (const e of enemies) { e.unit.dispose(); e.laser?.material.dispose(); }
      for (const m of miners) m.unit.dispose();
      player.unit.dispose();
      for (const p of pickups) p.glow?.material.dispose();
      for (const m of Object.values(mats)) m.dispose();
      for (const m of pickupMats.values()) m.dispose();
      own.removeFromParent();
      level.dispose();
      fx.clear();
      hud.bossBar(null); hud.setTimer(null); hud.setArrow(false);
    },
  };

  function star2Met() {
    const s = mission.star2;
    if (s.kind === 'time') return run.time <= s.limit;
    if (s.kind === 'damage') return run.damage < s.limit;
    if (s.kind === 'nomedkit') return run.medkits === 0;
    return false;
  }
  return api;
}
