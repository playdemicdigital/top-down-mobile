// Builds a mission's world from its character map: ground, canyon rock, plank walls, buildings,
// props, rails, lights. Also owns everything spatial the game asks about: collisions, ray casts
// for bullets and sight, and the flow field enemies follow to reach the player.
import * as THREE from 'three';
import { TILE, BREAKABLE } from './config.js';
import { groundTexture, rockTexture, plankTexture, tinTexture, spriteTextures, rng, hash2 } from './textures.js';

const MARGIN = 9;                 // cells of rock drawn beyond the map
const NAV = 2;                    // nav cells per map cell side (1 unit squares)
const WALL_H = 2.3;

// Props placed from one map character. size scales the model (its 'fit' extent is 1 unit).
const PROPS = {
  c: { model: 'crate', size: 1.3, box: 0.9, breakable: 'crate', turn: 0.5 },
  C: { model: 'crate', size: 1.45, box: 0.9, breakable: 'crate', turn: 0.3, stack: true },
  b: { model: 'barrel', size: 1.45, round: 0.85, breakable: 'barrel', turn: 6.3 },
  k: { model: 'keg', size: 1.3, round: 0.9, turn: 6.3 },
  o: { model: 'rock', size: 3.1, round: 0.72, turn: 6.3 },
  t: { model: 'cactus', size: 3.3, r: 0.36, turn: 6.3 },
  d: { model: 'deadtree', size: 4.4, r: 0.38, turn: 6.3 },
  s: { model: 'sandbags', size: 2.3, box: 0.92, yaw: 0 },
  S: { model: 'sandbags', size: 2.3, box: 0.92, yaw: Math.PI / 2 },
  l: { model: 'lamp', size: 3.2, r: 0.24, light: { color: 0xffb060, y: 2.5, radius: 9, power: 1 }, turn: 6.3 },
  T: { model: 'truck', size: 5.4, box: 0.9, yaw: Math.PI / 2, wide: true },
  A: { model: 'tent', size: 3.5, box: 0.86, yaw: 0, wide: true },
  W: { model: 'tower', size: 6.6, box: 0.8 },
  m: { model: 'minecart', size: 1.8, box: 0.9, yaw: Math.PI / 2, rail: true },
};
const FALLBACK = {
  crate: [0xa9743f, 'box', 1, 1, 1], barrel: [0xb83a2a, 'cyl', 0.72, 1, 0.72], keg: [0x8a5a34, 'cyl', 0.8, 1, 0.8],
  rock: [0xc48152, 'rock', 1, 0.55, 0.8], cactus: [0x5f9a55, 'cyl', 0.22, 1, 0.22], deadtree: [0x6b4a3a, 'cyl', 0.14, 1, 0.14],
  sandbags: [0xb59a6a, 'box', 1, 0.42, 0.36], lamp: [0x6b4a3a, 'cyl', 0.07, 1, 0.07], truck: [0x4d8f8a, 'box', 0.44, 0.4, 1],
  tent: [0xc9b083, 'box', 1, 0.6, 0.8], tower: [0x8a5a34, 'box', 0.4, 1, 0.4], minecart: [0x5a5a60, 'box', 0.6, 0.55, 1],
  shack: [0x9a4a36, 'box', 1, 0.75, 0.9], depot: [0x9a4a36, 'box', 1, 0.42, 0.5], cache: [0xb83a2a, 'box', 1, 0.6, 0.7],
};

/** Adds an axis-aligned box to plain attribute arrays (positions, uvs). Normals are computed later. */
function pushBox(out, x0, y0, z0, x1, y1, z1, uScale = 0.5, vScale = 0.5) {
  const quad = (a, b, c, d, w, h) => {
    out.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    out.uv.push(0, 0, w, 0, w, h, 0, 0, w, h, 0, h);
  };
  const w = (x1 - x0) * uScale, d = (z1 - z0) * uScale, h = (y1 - y0) * vScale;
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], w, h);       // south
  quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], w, h);       // north
  quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], d, h);       // east
  quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], d, h);       // west
  quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], w, d);       // top
}
function toGeometry(out, colors) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  if (out.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function buildLevel(mission, assets, opts = {}) {
  const map = mission.map;
  const W = map[0].length, H = map.length;
  const mood = mission.moodDef;
  const seed = [...mission.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
  const rand = rng(seed);
  const group = new THREE.Group();
  group.name = `level:${mission.id}`;
  const disposables = [];
  const sprites = spriteTextures();

  const at = (cx, cz) => (cx < 0 || cz < 0 || cx >= W || cz >= H ? '#' : map[cz][cx]);
  const isRock = (cx, cz) => at(cx, cz) === '#';
  const cellX = (cx) => (cx + 0.5) * TILE, cellZ = (cz) => (cz + 0.5) * TILE;

  // ---- colliders -----------------------------------------------------------------------------
  const colliders = [];
  const cellLists = Array.from({ length: W * H }, () => []);
  function addCollider(c) {
    c.walk = c.walk !== false; c.bullets = c.bullets !== false; c.dead = false; c.stamp = 0;
    const hx = c.r ?? c.hx, hz = c.r ?? c.hz;
    const x0 = Math.max(0, Math.floor((c.x - hx) / TILE)), x1 = Math.min(W - 1, Math.floor((c.x + hx) / TILE));
    const z0 = Math.max(0, Math.floor((c.z - hz) / TILE)), z1 = Math.min(H - 1, Math.floor((c.z + hz) / TILE));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) cellLists[z * W + x].push(c);
    colliders.push(c);
    return c;
  }
  const boxCol = (x, z, hx, hz, extra) => addCollider({ x, z, hx, hz, ...extra });
  const roundCol = (x, z, r, extra) => addCollider({ x, z, r, ...extra });

  // ---- materials -----------------------------------------------------------------------------
  const mats = new Map();
  function modelMaterial(name, tint) {
    const key = `${name}:${tint ?? ''}`;
    if (!mats.has(key)) {
      const m = assets.models?.[name];
      const mat = new THREE.MeshLambertMaterial({ map: m?.map || null, color: tint ?? (m?.map ? 0xffffff : FALLBACK[name]?.[0] ?? 0x999999) });
      mats.set(key, mat); disposables.push(mat);
    }
    return mats.get(key);
  }
  const fallbackGeo = new Map();
  function modelGeometry(name) {
    const m = assets.models?.[name];
    if (m) return { geometry: m.geometry, size: m.size };
    if (!fallbackGeo.has(name)) {
      const [, shape, sx, sy, sz] = FALLBACK[name] || [0, 'box', 1, 1, 1];
      let g;
      if (shape === 'cyl') g = new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 10);
      else if (shape === 'rock') g = new THREE.IcosahedronGeometry(0.5, 0).scale(sx, sy, sz);
      else g = new THREE.BoxGeometry(sx, sy, sz);
      g.translate(0, sy / 2, 0);
      fallbackGeo.set(name, { geometry: g, size: [sx, sy, sz] });
      disposables.push(g);
    }
    return fallbackGeo.get(name);
  }
  /** A model instance. `size` is the world length of the model's fitted extent. */
  function placeModel(name, x, z, size, yaw = 0, y = 0) {
    const { geometry, size: dims } = modelGeometry(name);
    const mesh = new THREE.Mesh(geometry, modelMaterial(name));
    mesh.position.set(x, y, z); mesh.rotation.y = yaw; mesh.scale.setScalar(size);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.dims = dims.map((d) => d * size);
    group.add(mesh);
    return mesh;
  }
  /** Half extents of a placed model on the ground, allowing for quarter turns. */
  function footprint(mesh, yaw) {
    const [dx, , dz] = mesh.userData.dims;
    const quarter = Math.abs(Math.sin(yaw)) > 0.7;
    return quarter ? [dz / 2, dx / 2] : [dx / 2, dz / 2];
  }

  // ---- scan the map --------------------------------------------------------------------------
  const spawns = { player: { x: W, z: H }, exit: null, enemies: [], reinforce: [], relics: [], stashes: [], health: [], ammo: [], objectives: [] };
  const breakables = [];
  const lights = [];
  const fires = [];
  const solid = new Uint8Array(W * H);          // rock: blocks everything
  const built = new Uint8Array(W * H);          // rock, wall or building: darkens the ground beside it
  const railCells = [];
  const wallCells = [];
  const rects = [];
  const seen = new Uint8Array(W * H);

  for (let cz = 0; cz < H; cz++) for (let cx = 0; cx < W; cx++) {
    const ch = map[cz][cx], x = cellX(cx), z = cellZ(cz), i = cz * W + cx;
    if (ch === '#') { solid[i] = 1; built[i] = 1; continue; }
    if (ch === 'w') { wallCells.push([cx, cz]); built[i] = 1; continue; }
    if ((ch === 'H' || ch === 'D') && !seen[i]) {
      let x1 = cx, z1 = cz;
      while (at(x1 + 1, cz) === ch) x1++;
      while (at(cx, z1 + 1) === ch) z1++;
      for (let zz = cz; zz <= z1; zz++) for (let xx = cx; xx <= x1; xx++) { seen[zz * W + xx] = 1; built[zz * W + xx] = 1; }
      rects.push({ kind: ch === 'H' ? 'shack' : 'depot', cx0: cx, cz0: cz, cx1: x1, cz1: z1 });
      continue;
    }
    if (ch === '=' || ch === 'm') railCells.push([cx, cz]);
    switch (ch) {
      case 'P': spawns.player = { x, z }; break;
      case 'X': spawns.exit = { x, z }; break;
      case '1': spawns.enemies.push({ type: 'jackal', x, z }); break;
      case '2': spawns.enemies.push({ type: 'bruiser', x, z }); break;
      case '3': spawns.enemies.push({ type: 'sharpshooter', x, z }); break;
      case 'B': spawns.enemies.push({ type: 'foreman', x, z }); break;
      case 'r': spawns.reinforce.push({ x, z }); break;
      case '*': spawns.relics.push({ x, z, index: spawns.relics.length }); break;
      case '$': spawns.stashes.push({ x, z }); break;
      case '+': spawns.health.push({ x, z }); break;
      case 'a': spawns.ammo.push({ x, z }); break;
      case 'O': spawns.objectives.push({ x, z, index: spawns.objectives.length }); break;
      default: break;
    }
  }

  // ---- ground --------------------------------------------------------------------------------
  {
    const gx = W * NAV, gz = H * NAV;
    const pos = [], uv = [], col = [], idx = [];
    const base = new THREE.Color(1, 1, 1), path = new THREE.Color(1.12, 1.07, 0.98), gravel = new THREE.Color(0.8, 0.78, 0.78);
    const tmp = new THREE.Color();
    for (let j = 0; j <= gz; j++) for (let i = 0; i <= gx; i++) {
      const x = i * (TILE / NAV), z = j * (TILE / NAV);
      pos.push(x, 0, z); uv.push(x / 11, z / 11);
      // the four map cells that meet at this vertex
      let shade = 0, paths = 0, rails = 0;
      for (const [ox, oz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
        const cx = Math.floor((i + ox) / NAV), cz = Math.floor((j + oz) / NAV);
        if (cx < 0 || cz < 0 || cx >= W || cz >= H || built[cz * W + cx]) shade++;
        else if (map[cz][cx] === ',') paths++;
        else if (map[cz][cx] === '=' || map[cz][cx] === 'm') rails++;
      }
      tmp.copy(base).lerp(path, paths / 4).lerp(gravel, rails / 4);
      const blotch = 0.97 + 0.06 * hash2(Math.floor(i / 6), Math.floor(j / 6), seed);
      tmp.multiplyScalar(blotch * (1 - 0.1 * shade));
      col.push(tmp.r, tmp.g, tmp.b);
    }
    for (let j = 0; j < gz; j++) for (let i = 0; i < gx; i++) {
      const a = j * (gx + 1) + i, b = a + 1, c = a + gx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const tex = groundTexture(mood.ground, seed);
    const mat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(g, mat, tex);
    // a wide apron under the rock rim so the far edge of the screen is never empty
    const apronG = new THREE.PlaneGeometry(W * TILE + 400, H * TILE + 400).rotateX(-Math.PI / 2);
    const apronM = new THREE.MeshBasicMaterial({ color: new THREE.Color(mood.rock.dark).multiplyScalar(0.5) });
    const apron = new THREE.Mesh(apronG, apronM);
    apron.position.set(W * TILE / 2, -0.2, H * TILE / 2);
    group.add(apron);
    disposables.push(apronG, apronM);
  }

  // ---- canyon rock ---------------------------------------------------------------------------
  {
    const EW = W + MARGIN * 2, EH = H + MARGIN * 2;
    // distance (in cells) from each rock cell to the nearest open cell
    const dist = new Uint8Array(EW * EH).fill(255);
    const queue = [];
    for (let z = 0; z < EH; z++) for (let x = 0; x < EW; x++) {
      if (!isRock(x - MARGIN, z - MARGIN)) { dist[z * EW + x] = 0; queue.push(x, z); }
    }
    for (let q = 0; q < queue.length; q += 2) {
      const x = queue[q], z = queue[q + 1], d = dist[z * EW + x];
      for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox, nz = z + oz;
        if (nx < 0 || nz < 0 || nx >= EW || nz >= EH) continue;
        if (dist[nz * EW + nx] > d + 1) { dist[nz * EW + nx] = d + 1; queue.push(nx, nz); }
      }
    }
    const heightOf = (cx, cz) => {
      if (!isRock(cx, cz)) return 0;
      const ex = cx + MARGIN, ez = cz + MARGIN;
      const d = ex < 0 || ez < 0 || ex >= EW || ez >= EH ? 9 : dist[ez * EW + ex];
      const chunk = hash2(cx >> 1, cz >> 1, seed), fine = hash2(cx, cz, seed + 3);
      let h = d <= 1 ? 2.5 : d === 2 ? 3.7 : d === 3 ? 4.9 : 5.7;
      h += (chunk - 0.5) * 1.3 + (fine - 0.5) * 0.5;
      // rock that stands between the camera and open ground is kept low so it hides little
      if (d <= 1 && (!isRock(cx, cz - 1) || !isRock(cx - 1, cz - 1) || !isRock(cx + 1, cz - 1))) h = 1.25 + fine * 0.5;
      return Math.round(h * 10) / 10;
    };
    const touchesOpen = (gx, gz) => !isRock(gx, gz) || !isRock(gx - 1, gz) || !isRock(gx, gz - 1) || !isRock(gx - 1, gz - 1);
    // corner (gx, gz) is the north-west corner of cell (gx, gz)
    const cornerBase = (gx, gz) => {
      if (!touchesOpen(gx, gz)) return [gx * TILE, gz * TILE];
      return [gx * TILE + (hash2(gx, gz, seed + 5) - 0.5) * 0.7, gz * TILE + (hash2(gx, gz, seed + 6) - 0.5) * 0.7];
    };
    const cornerTop = (gx, gz) => {
      const [bx, bz] = cornerBase(gx, gz);
      if (!touchesOpen(gx, gz)) return [bx, bz];
      let dx = 0, dz = 0;
      for (const [ox, oz] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) if (isRock(gx + ox, gz + oz)) { dx += ox + 0.5; dz += oz + 0.5; }
      const len = Math.hypot(dx, dz) || 1;
      return [bx + (dx / len) * 0.5, bz + (dz / len) * 0.5];
    };
    // each grid corner is also lifted or sunk a little, so the tops are tilted facets, not slabs
    const cornerLift = (gx, gz) => (hash2(gx, gz, seed + 7) - 0.5) * (touchesOpen(gx, gz) ? 0.5 : 1.1);
    const top = { pos: [], col: [], uv: [] }, side = { pos: [], uv: [] };
    for (let cz = -MARGIN; cz < H + MARGIN; cz++) for (let cx = -MARGIN; cx < W + MARGIN; cx++) {
      if (!isRock(cx, cz)) continue;
      const h = heightOf(cx, cz);
      const corners = [[cx, cz], [cx + 1, cz], [cx, cz + 1], [cx + 1, cz + 1]];
      const [nw, ne, sw, se] = corners.map(([gx, gz]) => { const [x, z] = cornerTop(gx, gz); return [x, h + cornerLift(gx, gz), z]; });
      // split along the diagonal that keeps the two facets closest to flat
      const tris = Math.abs(nw[1] - se[1]) < Math.abs(ne[1] - sw[1]) ? [nw, sw, se, nw, se, ne] : [nw, sw, ne, ne, sw, se];
      for (const c of tris) { top.pos.push(c[0], c[1], c[2]); top.uv.push(c[0] / 9, c[2] / 9); }
      const lift = 0.84 + Math.min(0.28, h * 0.045) + (hash2(cx, cz, seed + 9) - 0.5) * 0.12;
      for (let k = 0; k < 6; k++) top.col.push(lift, lift, lift);
      // sides: [neighbour dx, dz, corner a, corner b] with a -> b running clockwise seen from above
      const edges = [[0, -1, [cx + 1, cz], [cx, cz]], [1, 0, [cx + 1, cz + 1], [cx + 1, cz]], [0, 1, [cx, cz + 1], [cx + 1, cz + 1]], [-1, 0, [cx, cz], [cx, cz + 1]]];
      for (const [dx, dz, a, b] of edges) {
        const nh = heightOf(cx + dx, cz + dz);
        if (nh >= h - 0.05) continue;
        const open = !isRock(cx + dx, cz + dz);
        const a0 = open ? cornerBase(...a) : cornerTop(...a), b0 = open ? cornerBase(...b) : cornerTop(...b);
        const a1 = cornerTop(...a), b1 = cornerTop(...b);
        const la = cornerLift(...a), lb = cornerLift(...b);
        const ya0 = open ? 0 : nh + la, yb0 = open ? 0 : nh + lb, ya1 = h + la, yb1 = h + lb;
        side.pos.push(a0[0], ya0, a0[1], b0[0], yb0, b0[1], b1[0], yb1, b1[1], a0[0], ya0, a0[1], b1[0], yb1, b1[1], a1[0], ya1, a1[1]);
        const ua = (a0[0] + a0[1]) / 4.5, ub = (b0[0] + b0[1]) / 4.5;
        side.uv.push(ua, ya0 / 6, ub, yb0 / 6, ub, yb1 / 6, ua, ya0 / 6, ub, yb1 / 6, ua, ya1 / 6);
      }
    }
    const gTop = toGeometry(top, true), gSide = toGeometry(side);
    const topTex = groundTexture([mood.rock.top, mood.rock.side, mood.rock.side, mood.rock.dark], seed + 21, 0.34);
    const mTop = new THREE.MeshLambertMaterial({ map: topTex, vertexColors: true });
    const tex = rockTexture(mood.rock, seed);
    const mSide = new THREE.MeshLambertMaterial({ map: tex });
    const meshTop = new THREE.Mesh(gTop, mTop), meshSide = new THREE.Mesh(gSide, mSide);
    meshTop.receiveShadow = meshSide.receiveShadow = true;
    meshTop.castShadow = meshSide.castShadow = true;
    group.add(meshTop, meshSide);
    disposables.push(gTop, gSide, mTop, mSide, tex, topTex);
  }

  // ---- plank walls ---------------------------------------------------------------------------
  if (wallCells.length) {
    const out = { pos: [], uv: [] }, cap = { pos: [], uv: [] };
    const joins = (cx, cz) => 'wHD'.includes(at(cx, cz));
    const T = 0.2;      // half thickness
    for (const [cx, cz] of wallCells) {
      const x = cellX(cx), z = cellZ(cz), half = TILE / 2;
      const n = joins(cx, cz - 1), s = joins(cx, cz + 1), e = joins(cx + 1, cz), w = joins(cx - 1, cz);
      const h = WALL_H + (hash2(cx, cz, seed) - 0.5) * 0.18;
      const lone = !n && !s && !e && !w;
      if (e || w || lone) {
        const x0 = w || lone ? x - half : x - T, x1 = e || lone ? x + half : x + T;
        pushBox(out, x0, 0, z - T, x1, h, z + T, 0.5, 1 / WALL_H);
        pushBox(cap, x0 - 0.04, h, z - T - 0.06, x1 + 0.04, h + 0.1, z + T + 0.06);
        boxCol((x0 + x1) / 2, z, (x1 - x0) / 2, T + 0.02, { h });
      }
      if (n || s) {
        const z0 = n ? z - half : z - T, z1 = s ? z + half : z + T;
        pushBox(out, x - T, 0, z0, x + T, h, z1, 0.5, 1 / WALL_H);
        pushBox(cap, x - T - 0.06, h, z0 - 0.04, x + T + 0.06, h + 0.1, z1 + 0.04);
        boxCol(x, (z0 + z1) / 2, T + 0.02, (z1 - z0) / 2, { h });
      }
      // a post where the wall ends or turns
      const count = [n, s, e, w].filter(Boolean).length;
      if (lone || count === 1 || ((n || s) && (e || w))) {
        pushBox(cap, x - 0.26, 0, z - 0.26, x + 0.26, h + 0.22, z + 0.26);
      }
    }
    const g = toGeometry(out), gCap = toGeometry(cap);
    const tex = plankTexture(mood.wood, seed);
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    const capMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(mood.wood).multiplyScalar(0.8) });
    const mesh = new THREE.Mesh(g, mat), capMesh = new THREE.Mesh(gCap, capMat);
    mesh.castShadow = mesh.receiveShadow = capMesh.castShadow = capMesh.receiveShadow = true;
    group.add(mesh, capMesh);
    disposables.push(g, gCap, tex, mat, capMat);
  }

  // ---- buildings -----------------------------------------------------------------------------
  for (const r of rects) {
    const rw = (r.cx1 - r.cx0 + 1) * TILE, rd = (r.cz1 - r.cz0 + 1) * TILE;
    const x = (r.cx0 + r.cx1 + 1) * TILE / 2, z = (r.cz0 + r.cz1 + 1) * TILE / 2;
    const { size: dims } = modelGeometry(r.kind);
    // turn the model so its long side lies along the rectangle's long side, door to the south
    const modelLongX = dims[0] >= dims[2], rectLongX = rw >= rd;
    const yaw = modelLongX === rectLongX ? 0 : Math.PI / 2;
    const mx = yaw ? dims[2] : dims[0], mz = yaw ? dims[0] : dims[2];
    const size = Math.min((rw - 0.3) / mx, (rd - 0.3) / mz, 4.4 / dims[1]);
    const mesh = placeModel(r.kind, x, z, size, yaw);
    const [hx, hz] = footprint(mesh, yaw);
    boxCol(x, z, hx * 0.94, hz * 0.94, { h: mesh.userData.dims[1], building: true });
  }

  // ---- props ---------------------------------------------------------------------------------
  for (let cz = 0; cz < H; cz++) for (let cx = 0; cx < W; cx++) {
    const ch = map[cz][cx], def = PROPS[ch];
    if (!def) continue;
    let x = cellX(cx), z = cellZ(cz);
    if (def.wide) x += TILE / 2;
    else if (!def.rail && ch !== 's' && ch !== 'S') { x += (rand() - 0.5) * 0.5; z += (rand() - 0.5) * 0.5; }
    const yaw = def.yaw ?? (def.turn ? (rand() - 0.5) * def.turn : 0);
    const size = def.size * (def.turn && !def.breakable ? 0.9 + rand() * 0.25 : 1);
    const mesh = placeModel(def.model, x, z, size, yaw);
    const meshes = [mesh];
    let col;
    if (def.r) col = roundCol(x, z, def.r, { h: mesh.userData.dims[1] });
    else if (def.round) col = roundCol(x, z, Math.max(mesh.userData.dims[0], mesh.userData.dims[2]) / 2 * def.round, { h: mesh.userData.dims[1] });
    else {
      const [hx, hz] = footprint(mesh, yaw);
      col = boxCol(x, z, hx * def.box, hz * def.box, { h: mesh.userData.dims[1] });
    }
    if (def.stack) {
      const up = placeModel(def.model, x + 0.12, z - 0.08, size * 0.82, yaw + 0.5, mesh.userData.dims[1] * 0.98);
      meshes.push(up);
    }
    if (def.breakable) {
      const b = BREAKABLE[def.breakable];
      breakables.push({ kind: def.breakable, x, z, hp: b.hp * (def.stack ? 1.7 : 1), meshes, col, stack: !!def.stack, height: mesh.userData.dims[1] });
      col.breakable = breakables[breakables.length - 1];
    }
    if (def.light && mood.lamps > 0) lights.push({ x, y: def.light.y, z, color: def.light.color, radius: def.light.radius, power: def.light.power * mood.lamps, flicker: 0.12 });
  }

  // fuel caches for the "destroy" mission
  if (mission.objective.kind === 'destroy') {
    for (const o of spawns.objectives) {
      const mesh = placeModel('cache', o.x, o.z, 2.7, (rand() - 0.5) * 0.6);
      const [hx, hz] = footprint(mesh, 0);
      const col = boxCol(o.x, o.z, hx * 0.85, hz * 0.85, { h: mesh.userData.dims[1] });
      const b = { kind: 'cache', x: o.x, z: o.z, hp: BREAKABLE.cache.hp, meshes: [mesh], col, objective: o.index, height: mesh.userData.dims[1] };
      breakables.push(b); col.breakable = b; o.breakable = b;
    }
  }

  // ---- campfires -----------------------------------------------------------------------------
  {
    const stoneG = new THREE.IcosahedronGeometry(0.2, 0), logG = new THREE.CylinderGeometry(0.09, 0.11, 1.0, 6);
    const stoneM = new THREE.MeshLambertMaterial({ color: 0x6f6a68 }), logM = new THREE.MeshLambertMaterial({ color: 0x3d2a20 });
    const flameM = new THREE.SpriteMaterial({ map: sprites.glow, color: 0xffa040, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    disposables.push(stoneG, logG, stoneM, logM, flameM);
    for (let cz = 0; cz < H; cz++) for (let cx = 0; cx < W; cx++) {
      if (map[cz][cx] !== 'F') continue;
      const x = cellX(cx), z = cellZ(cz);
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2, s = new THREE.Mesh(stoneG, stoneM);
        s.position.set(x + Math.cos(a) * 0.62, 0.1, z + Math.sin(a) * 0.62);
        s.scale.set(1 + rand() * 0.5, 0.8 + rand() * 0.4, 1 + rand() * 0.5); s.rotation.y = rand() * 6;
        s.castShadow = true; group.add(s);
      }
      for (let i = 0; i < 3; i++) {
        const l = new THREE.Mesh(logG, logM);
        l.position.set(x, 0.14 + i * 0.03, z); l.rotation.set(Math.PI / 2, 0, i * 2.1 + rand()); group.add(l);
      }
      const flame = new THREE.Sprite(flameM);
      flame.position.set(x, 0.7, z); flame.scale.set(1.5, 1.9, 1);
      group.add(flame);
      fires.push({ x, z, flame, seed: rand() * 10 });
      roundCol(x, z, 0.6, { bullets: false, h: 0.3 });
      lights.push({ x, y: 1.1, z, color: 0xff8a3a, radius: 11, power: 1.25 * Math.max(0.5, mood.lamps), flicker: 0.3 });
    }
  }

  // ---- rails ---------------------------------------------------------------------------------
  if (railCells.length) {
    const rail = { pos: [], uv: [] }, tie = { pos: [], uv: [] };
    for (const [cx, cz] of railCells) {
      const x0 = cx * TILE, z = cellZ(cz);
      pushBox(rail, x0, 0.1, z - 0.62, x0 + TILE, 0.2, z - 0.52);
      pushBox(rail, x0, 0.1, z + 0.52, x0 + TILE, 0.2, z + 0.62);
      for (let k = 0; k < 3; k++) {
        const tx = x0 + (k + 0.5) * TILE / 3;
        pushBox(tie, tx - 0.14, 0.01, z - 0.95, tx + 0.14, 0.11, z + 0.95);
      }
    }
    const gRail = toGeometry(rail), gTie = toGeometry(tie);
    const mRail = new THREE.MeshLambertMaterial({ color: 0x7c7f88 }), mTie = new THREE.MeshLambertMaterial({ color: 0x4a3528 });
    const a = new THREE.Mesh(gRail, mRail), b = new THREE.Mesh(gTie, mTie);
    a.receiveShadow = b.receiveShadow = true;
    group.add(a, b);
    disposables.push(gRail, gTie, mRail, mTie);
  }

  // ---- loose stones scattered on open ground -------------------------------------------------
  {
    const geometry = new THREE.DodecahedronGeometry(0.5, 0);
    geometry.translate(0, 0.28, 0);
    const stoneMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(mood.rock.side).lerp(new THREE.Color(mood.ground[1]), 0.5), flatShading: true });
    disposables.push(geometry, stoneMat);
    const spots = [];
    for (let cz = 1; cz < H - 1; cz++) for (let cx = 1; cx < W - 1; cx++) {
      if (map[cz][cx] === '.' && rand() < 0.045) spots.push([cellX(cx) + (rand() - 0.5) * 1.4, cellZ(cz) + (rand() - 0.5) * 1.4]);
    }
    if (spots.length) {
      const inst = new THREE.InstancedMesh(geometry, stoneMat, spots.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      spots.forEach(([x, z], i) => {
        const k = 0.25 + rand() * 0.4;
        m.compose(p.set(x, -0.02, z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rand() * 6.3), s.set(k, k * (0.6 + rand() * 0.5), k));
        inst.setMatrixAt(i, m);
      });
      inst.receiveShadow = true; inst.castShadow = true;
      group.add(inst);
    }
  }

  // ---- light pools under lamps and fires -----------------------------------------------------
  const poolG = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  disposables.push(poolG);
  for (const l of lights) {
    const mat = new THREE.MeshBasicMaterial({ map: sprites.pool, color: l.color, transparent: true, opacity: 0.3 * l.power, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const pool = new THREE.Mesh(poolG, mat);
    pool.position.set(l.x, 0.05, l.z); pool.scale.setScalar(l.radius * 1.5);
    pool.renderOrder = 2;
    group.add(pool);
    l.pool = pool; l.baseOpacity = mat.opacity;
    disposables.push(mat);
    if (l.flicker < 0.2) {                       // a lantern: a small bright core at the lamp head
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: sprites.glow, color: l.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.9 }));
      core.position.set(l.x, l.y, l.z); core.scale.setScalar(1.5);
      group.add(core);
      disposables.push(core.material);
    }
  }

  for (const child of group.children) { child.matrixAutoUpdate = false; child.updateMatrix(); }
  for (const f of fires) f.flame.matrixAutoUpdate = true;       // flames flicker

  // ---------------------------------------------------------------------------------------------
  // Spatial queries
  // ---------------------------------------------------------------------------------------------
  const width = W * TILE, depth = H * TILE;
  const solidAt = (x, z) => {
    const cx = Math.floor(x / TILE), cz = Math.floor(z / TILE);
    return cx < 0 || cz < 0 || cx >= W || cz >= H || solid[cz * W + cx] === 1;
  };

  /** Push a circle out of rock and of everything that blocks walking. Mutates p ({x, z}). */
  function resolve(p, r) {
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      const cx0 = Math.floor((p.x - r) / TILE), cx1 = Math.floor((p.x + r) / TILE);
      const cz0 = Math.floor((p.z - r) / TILE), cz1 = Math.floor((p.z + r) / TILE);
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
        const inside = cx >= 0 && cz >= 0 && cx < W && cz < H;
        if (!inside || solid[cz * W + cx]) {
          if (pushOutBox(p, r, (cx + 0.5) * TILE, (cz + 0.5) * TILE, TILE / 2, TILE / 2)) moved = true;
          continue;
        }
        for (const c of cellLists[cz * W + cx]) {
          if (c.dead || !c.walk) continue;
          if (c.r !== undefined) {
            const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = r + c.r;
            if (d < min) {
              if (d < 1e-4) { p.x += min; } else { p.x = c.x + dx / d * min; p.z = c.z + dz / d * min; }
              moved = true;
            }
          } else if (pushOutBox(p, r, c.x, c.z, c.hx, c.hz)) moved = true;
        }
      }
      if (!moved) break;
    }
    return p;
  }
  function pushOutBox(p, r, bx, bz, hx, hz) {
    const dx = p.x - bx, dz = p.z - bz;
    const qx = Math.max(-hx, Math.min(hx, dx)), qz = Math.max(-hz, Math.min(hz, dz));
    const ox = dx - qx, oz = dz - qz;
    const d2 = ox * ox + oz * oz;
    if (d2 >= r * r) return false;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      p.x = bx + qx + ox / d * r; p.z = bz + qz + oz / d * r;
    } else {
      // centre is inside the box: leave by the nearest side
      const px = hx - Math.abs(dx), pz = hz - Math.abs(dz);
      if (px < pz) p.x = bx + Math.sign(dx || 1) * (hx + r); else p.z = bz + Math.sign(dz || 1) * (hz + r);
    }
    return true;
  }

  /** Does a circle touch rock or anything that blocks walking? */
  function blocked(x, z, r) {
    const cx0 = Math.floor((x - r) / TILE), cx1 = Math.floor((x + r) / TILE);
    const cz0 = Math.floor((z - r) / TILE), cz1 = Math.floor((z + r) / TILE);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      if (cx < 0 || cz < 0 || cx >= W || cz >= H || solid[cz * W + cx]) {
        const dx = x - Math.max(cx * TILE, Math.min((cx + 1) * TILE, x)), dz = z - Math.max(cz * TILE, Math.min((cz + 1) * TILE, z));
        if (dx * dx + dz * dz < r * r) return true;
        continue;
      }
      for (const c of cellLists[cz * W + cx]) {
        if (c.dead || !c.walk) continue;
        if (c.r !== undefined) { if (Math.hypot(x - c.x, z - c.z) < r + c.r) return true; } else {
          const dx = Math.abs(x - c.x) - c.hx, dz = Math.abs(z - c.z) - c.hz;
          if (dx < r && dz < r && (dx < 0 || dz < 0 || dx * dx + dz * dz < r * r)) return true;
        }
      }
    }
    return false;
  }

  let stamp = 0;
  /**
   * First thing a segment hits among rock and bullet-blocking colliders.
   * @returns {{t:number, x:number, z:number, col:object|null}|null} t is 0..1 along the segment
   */
  function raycast(x0, z0, x1, z1, skip = null) {
    stamp++;
    const dx = x1 - x0, dz = z1 - z0;
    let cx = Math.floor(x0 / TILE), cz = Math.floor(z0 / TILE);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tDX = dx !== 0 ? Math.abs(TILE / dx) : Infinity, tDZ = dz !== 0 ? Math.abs(TILE / dz) : Infinity;
    let tMaxX = dx !== 0 ? ((dx > 0 ? (cx + 1) * TILE : cx * TILE) - x0) / dx : Infinity;
    let tMaxZ = dz !== 0 ? ((dz > 0 ? (cz + 1) * TILE : cz * TILE) - z0) / dz : Infinity;
    let tEnter = 0, best = null;
    for (let guard = 0; guard < 400; guard++) {
      if (cx < 0 || cz < 0 || cx >= W || cz >= H || solid[cz * W + cx]) {
        if (!best || tEnter < best.t) best = { t: tEnter, x: x0 + dx * tEnter, z: z0 + dz * tEnter, col: null };
        return best;
      }
      for (const c of cellLists[cz * W + cx]) {
        if (c.dead || !c.bullets || c.stamp === stamp || c === skip) continue;
        c.stamp = stamp;
        const t = c.r !== undefined ? segCircle(x0, z0, dx, dz, c.x, c.z, c.r) : segBox(x0, z0, dx, dz, c.x, c.z, c.hx, c.hz);
        if (t !== null && (!best || t < best.t)) best = { t, x: x0 + dx * t, z: z0 + dz * t, col: c };
      }
      const tExit = Math.min(tMaxX, tMaxZ);
      if (best && best.t <= tExit) return best;
      if (tExit >= 1) return best;
      tEnter = tExit;
      if (tMaxX < tMaxZ) { cx += stepX; tMaxX += tDX; } else { cz += stepZ; tMaxZ += tDZ; }
    }
    return best;
  }
  function segBox(x0, z0, dx, dz, bx, bz, hx, hz) {
    let t0 = 0, t1 = 1;
    for (const [o, d, lo, hi] of [[x0, dx, bx - hx, bx + hx], [z0, dz, bz - hz, bz + hz]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return null; continue; }
      let a = (lo - o) / d, b = (hi - o) / d;
      if (a > b) [a, b] = [b, a];
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return null;
    }
    return t0;
  }
  function segCircle(x0, z0, dx, dz, cx, cz, r) {
    const fx = x0 - cx, fz = z0 - cz;
    const a = dx * dx + dz * dz;
    if (a < 1e-12) return fx * fx + fz * fz <= r * r ? 0 : null;
    const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
    if (c <= 0) return 0;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : null;
  }
  const clearLine = (x0, z0, x1, z1) => raycast(x0, z0, x1, z1) === null;

  // ---- navigation ----------------------------------------------------------------------------
  const NW = W * NAV, NH = H * NAV, CELL = TILE / NAV;
  const navBlocked = new Uint8Array(NW * NH);
  function bakeNav(x0 = 0, z0 = 0, x1 = NW - 1, z1 = NH - 1) {
    for (let z = Math.max(0, z0); z <= Math.min(NH - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(NW - 1, x1); x++) {
      navBlocked[z * NW + x] = blocked((x + 0.5) * CELL, (z + 0.5) * CELL, 0.42) ? 1 : 0;
    }
  }
  bakeNav();
  const navIndex = (x, z) => {
    const nx = Math.max(0, Math.min(NW - 1, Math.floor(x / CELL))), nz = Math.max(0, Math.min(NH - 1, Math.floor(z / CELL)));
    return nz * NW + nx;
  };
  /** The nearest walkable nav cell to a point (the point may sit inside a prop's safety margin). */
  function nearestOpen(x, z) {
    const start = navIndex(x, z);
    if (!navBlocked[start]) return start;
    const sx = start % NW, sz = (start / NW) | 0;
    for (let r = 1; r < 6; r++) for (let oz = -r; oz <= r; oz++) for (let ox = -r; ox <= r; ox++) {
      if (Math.max(Math.abs(ox), Math.abs(oz)) !== r) continue;
      const nx = sx + ox, nz = sz + oz;
      if (nx < 0 || nz < 0 || nx >= NW || nz >= NH) continue;
      if (!navBlocked[nz * NW + nx]) return nz * NW + nx;
    }
    return start;
  }
  /** Steps-to-target for every nav cell (65535 = unreachable). Reuses `out` when given. */
  function flowField(x, z, out) {
    const dist = out || new Uint16Array(NW * NH);
    dist.fill(65535);
    const start = nearestOpen(x, z);
    const queue = flowQueue;
    let head = 0, tail = 0;
    dist[start] = 0; queue[tail++] = start;
    while (head < tail) {
      const i = queue[head++], d = dist[i] + 1;
      const ix = i % NW, iz = (i / NW) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = ix + DIRS[k][0], nz = iz + DIRS[k][1];
        if (nx < 0 || nz < 0 || nx >= NW || nz >= NH) continue;
        const j = nz * NW + nx;
        if (navBlocked[j] || dist[j] <= d) continue;
        if (k >= 4 && (navBlocked[iz * NW + nx] || navBlocked[nz * NW + ix])) continue;     // no cutting corners
        dist[j] = d; queue[tail++] = j;
      }
    }
    return dist;
  }
  const flowQueue = new Int32Array(NW * NH);
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const dirOut = { x: 0, z: 0, d: 65535 };
  /** Unit direction that walks down the field from (x, z); d is the steps left. */
  function flowDir(dist, x, z) {
    const i = nearestOpen(x, z);
    const ix = i % NW, iz = (i / NW) | 0;
    let best = dist[i], bx = 0, bz = 0;
    for (let k = 0; k < 8; k++) {
      const nx = ix + DIRS[k][0], nz = iz + DIRS[k][1];
      if (nx < 0 || nz < 0 || nx >= NW || nz >= NH) continue;
      const j = nz * NW + nx;
      if (navBlocked[j]) continue;
      if (k >= 4 && (navBlocked[iz * NW + nx] || navBlocked[nz * NW + ix])) continue;
      if (dist[j] < best) { best = dist[j]; bx = (nx + 0.5) * CELL - x; bz = (nz + 0.5) * CELL - z; }
    }
    const len = Math.hypot(bx, bz);
    dirOut.d = dist[i];
    if (len < 1e-4) { dirOut.x = 0; dirOut.z = 0; } else { dirOut.x = bx / len; dirOut.z = bz / len; }
    return dirOut;
  }
  /** A walkable point near (x, z), used to drop reinforcements and loot where they can move. */
  function openPointNear(x, z) {
    const i = nearestOpen(x, z);
    return { x: ((i % NW) + 0.5) * CELL, z: (((i / NW) | 0) + 0.5) * CELL };
  }

  /** Take a broken prop out of the world. */
  function removeBreakable(b) {
    b.col.dead = true;
    for (const m of b.meshes) group.remove(m);
    const r = (b.col.r ?? Math.max(b.col.hx, b.col.hz)) + 1;
    bakeNav(Math.floor((b.x - r) / CELL), Math.floor((b.z - r) / CELL), Math.ceil((b.x + r) / CELL), Math.ceil((b.z + r) / CELL));
  }

  function dispose() {
    for (const d of disposables) d.dispose?.();
    group.removeFromParent();
  }

  return {
    group, W, H, width, depth, mood, spawns, breakables, lights, fires, colliders,
    solidAt, resolve, blocked, raycast, clearLine, flowField, flowDir, openPointNear, removeBreakable, dispose,
    nav: { NW, NH, CELL, blocked: navBlocked }, map,
  };
}
