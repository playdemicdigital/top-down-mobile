// Textures painted in code: ground, canyon rock, planks, and the small glow / ring / scorch
// sprites the effects use. Everything else is textured by the Tripo models.
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function texture(c, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function mix(a, b, t) {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return `#${ca.lerp(cb, t).getHexString()}`;
}

/** Soft blobs that wrap around the edges, so the texture tiles. */
function blobs(g, size, n, colour, rMin, rMax, alpha, rand) {
  for (let i = 0; i < n; i++) {
    const x = rand() * size, y = rand() * size, r = rMin + rand() * (rMax - rMin);
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
      const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grad.addColorStop(0, colour);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = alpha * (0.5 + rand() * 0.5);
      g.fillStyle = grad;
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  g.globalAlpha = 1;
}

/**
 * Dry cracked clay: plates of slightly different tone with fine dark seams, like a dried
 * riverbed, plus a few pebbles. `pal` is four colours from light to dark. Tiles seamlessly.
 */
export function groundTexture(pal, seed = 7, crack = 0.2) {
  const S = 512, [c, g] = canvas(S), rand = rng(seed);
  const N = 9, cell = S / N;                       // one jittered seed point per grid cell
  const px = new Float32Array(N * N), pz = new Float32Array(N * N), tone = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { px[i] = 0.15 + rand() * 0.7; pz[i] = 0.15 + rand() * 0.7; tone[i] = (rand() - 0.5) * 0.09; }
  const base = new THREE.Color(pal[0]), warm = new THREE.Color(pal[1]), dark = new THREE.Color(pal[3]);
  const sr = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  const img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const gx = x / cell, gy = y / cell, cx = Math.floor(gx), cy = Math.floor(gy);
    let d1 = 9, d2 = 9, id = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = cx + ox, ny = cy + oy, k = ((ny + N) % N) * N + ((nx + N) % N);
      const dx = nx + px[k] - gx, dy = ny + pz[k] - gy, dd = dx * dx + dy * dy;
      if (dd < d1) { d2 = d1; d1 = dd; id = k; } else if (dd < d2) d2 = dd;
    }
    const edge = Math.sqrt(d2) - Math.sqrt(d1);                 // 0 on a seam between two plates
    const seam = Math.max(0, 1 - edge / 0.05);
    const grain = (hash2(x, y, seed) - 0.5) * 0.035;
    const t = 0.5 + tone[id] * 5;                                // 0..1 between the two sand tones
    const k = 1 + tone[id] + grain;
    const m = seam * seam * crack;
    const i = (y * S + x) * 4;
    d[i] = sr(((base.r * (1 - t * 0.5) + warm.r * t * 0.5) * k) * (1 - m) + dark.r * m);
    d[i + 1] = sr(((base.g * (1 - t * 0.5) + warm.g * t * 0.5) * k) * (1 - m) + dark.g * m);
    d[i + 2] = sr(((base.b * (1 - t * 0.5) + warm.b * t * 0.5) * k) * (1 - m) + dark.b * m);
    d[i + 3] = 255;
  }
  // the colours above are sRGB hex values read as linear numbers: write them back as sRGB
  for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) { const v = d[i + j] / 255; d[i + j] = sr(v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); }
  g.putImageData(img, 0, 0);
  blobs(g, S, 10, pal[1], 60, 150, 0.16, rand);
  blobs(g, S, 8, mix(pal[0], '#ffffff', 0.2), 40, 120, 0.12, rand);
  // pebbles with a tiny shadow
  for (let i = 0; i < 34; i++) {
    const x = 6 + rand() * (S - 12), y = 6 + rand() * (S - 12), r = 1.4 + rand() * 2.8;
    g.fillStyle = pal[3]; g.globalAlpha = 0.3;
    g.beginPath(); g.ellipse(x + 1, y + 1.4, r, r * 0.8, 0, 0, 7); g.fill();
    g.fillStyle = mix(pal[1], '#ffffff', 0.12 + rand() * 0.2); g.globalAlpha = 0.9;
    g.beginPath(); g.ellipse(x, y, r, r * 0.8, rand() * 3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  return texture(c);
}

/** Layered sandstone for cliff sides. Tiles horizontally; v runs bottom to top. */
export function rockTexture(rock, seed = 11) {
  const W = 256, H = 256, [c, g] = canvas(W, H), rand = rng(seed);
  let y = 0;
  while (y < H) {
    const h = 6 + rand() * 26;
    const t = rand();
    g.fillStyle = mix(mix(rock.side, rock.dark, t * 0.55), rock.top, y / H * 0.35);
    g.fillRect(0, y, W, h + 1);
    // a darker seam under each layer
    g.fillStyle = rock.dark; g.globalAlpha = 0.35; g.fillRect(0, y, W, 1.5); g.globalAlpha = 1;
    y += h;
  }
  blobs(g, W, 16, rock.dark, 12, 44, 0.25, rand);
  blobs(g, W, 12, rock.top, 10, 40, 0.2, rand);
  g.globalAlpha = 1;
  // darker toward the foot of the cliff (canvas y grows downward, v = 0 is the bottom row)
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  return texture(c);
}

/** Upright painted planks for walls. */
export function plankTexture(base, seed = 3) {
  const S = 256, [c, g] = canvas(S), rand = rng(seed);
  const n = 6, w = S / n;
  for (let i = 0; i < n; i++) {
    const shade = rand();
    g.fillStyle = mix(base, shade > 0.5 ? '#ffffff' : '#000000', Math.abs(shade - 0.5) * 0.3);
    g.fillRect(i * w, 0, w, S);
    for (let k = 0; k < 7; k++) {            // grain
      g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1;
      const gx = i * w + 3 + rand() * (w - 6);
      g.beginPath(); g.moveTo(gx, rand() * S); g.lineTo(gx + (rand() - 0.5) * 3, rand() * S); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.42)'; g.fillRect(i * w, 0, 2, S);
    g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(i * w + 2, 0, 1.5, S);
    for (const ny of [22, S - 26]) {
      g.fillStyle = 'rgba(20,12,8,0.7)';
      g.beginPath(); g.arc(i * w + w / 2, ny + (rand() - 0.5) * 6, 2.2, 0, 7); g.fill();
    }
  }
  // a cross rail and weathering toward the ground
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, S * 0.62, S, 10);
  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, 'rgba(255,230,190,0.08)'); grad.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  return texture(c);
}

/** Rusty corrugated sheet for wall caps and roofs. */
export function tinTexture(seed = 5) {
  const S = 128, [c, g] = canvas(S), rand = rng(seed);
  g.fillStyle = '#8c6a55'; g.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 8) {
    const grad = g.createLinearGradient(x, 0, x + 8, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0.25)'); grad.addColorStop(0.5, 'rgba(255,255,255,0.16)'); grad.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = grad; g.fillRect(x, 0, 8, S);
  }
  blobs(g, S, 14, '#b5532c', 6, 26, 0.5, rand);
  blobs(g, S, 8, '#5a4036', 6, 20, 0.4, rand);
  return texture(c);
}

function radial(stops, size = 128) {
  const [c, g] = canvas(size);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, col] of stops) grad.addColorStop(at, col);
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  return texture(c, false);
}

let sprites = null;
/** Small shared sprites. Created once. */
export function spriteTextures() {
  if (sprites) return sprites;
  const glow = radial([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [0.6, 'rgba(255,255,255,0.14)'], [1, 'rgba(255,255,255,0)']]);
  const pool = radial([[0, 'rgba(255,255,255,0.9)'], [0.5, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']], 256);
  const shadow = radial([[0, 'rgba(0,0,0,0.6)'], [0.6, 'rgba(0,0,0,0.32)'], [1, 'rgba(0,0,0,0)']]);
  const scorch = (() => {
    const [c, g] = canvas(256), rand = rng(99);
    blobs(g, 256, 22, 'rgba(10,6,4,1)', 20, 70, 0.5, rand);
    const grad = g.createRadialGradient(128, 128, 20, 128, 128, 128);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(0.75, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
    return texture(c, false);
  })();
  const ring = (() => {
    const [c, g] = canvas(128);
    g.strokeStyle = '#fff'; g.lineWidth = 9;
    g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.16; g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 48, 0, 7); g.fill();
    return texture(c, false);
  })();
  const dashed = (() => {
    const [c, g] = canvas(256);
    g.strokeStyle = '#fff'; g.lineWidth = 12; g.setLineDash([34, 20]);
    g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]); g.lineWidth = 4; g.globalAlpha = 0.7;
    g.beginPath(); g.arc(128, 128, 90, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.12; g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 88, 0, 7); g.fill();
    return texture(c, false);
  })();
  const danger = (() => {
    const [c, g] = canvas(256);
    g.globalAlpha = 0.22; g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill();
    g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 8;
    g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2); g.stroke();
    return texture(c, false);
  })();
  const flash = (() => {
    const [c, g] = canvas(128);
    g.translate(64, 64);
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      const grad = g.createLinearGradient(0, 0, 60, 0);
      grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath(); g.moveTo(0, -7); g.lineTo(i % 2 ? 60 : 40, 0); g.lineTo(0, 7); g.fill();
    }
    const core = g.createRadialGradient(0, 0, 0, 0, 0, 26);
    core.addColorStop(0, 'rgba(255,255,255,1)'); core.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = core; g.fillRect(-64, -64, 128, 128);
    return texture(c, false);
  })();
  sprites = { glow, pool, shadow, scorch, ring, dashed, danger, flash };
  return sprites;
}
