// Generates the game's 2D artwork with the Higgsfield API: the title pictures and one picture
// per mission. Writes assets/art/<name>.jpg and assets/art/manifest.json (the list the game reads).
//   node tools/art.mjs submit [name…]      ask for every picture that has no request yet
//   node tools/art.mjs status              where each request stands, with its picture address
//   node tools/art.mjs fetch <raw-dir>     download finished pictures and convert them to JPEG
// Request ids are kept in tools/art-tasks.json. API calls go through curl so a cloud session's
// proxy (which adds the API key) is used; outside such a session set HIGGSFIELD_KEY to
// "<key id>:<key secret>". Pictures are served from a CloudFront host that the session's network
// settings must allow. Needs: curl, ffmpeg.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const outDir = path.join(here, '..', 'assets', 'art');
const TASKS = path.join(here, 'art-tasks.json');
const API = 'https://api.higgsfield.ai';
const MODEL = 'bytedance/seedream/v5.0/pro/text-to-image';
const KEY = process.env.HIGGSFIELD_KEY || 'proxy-injected';

const STYLE = 'Stylized low-poly hand-painted mobile game key art, chunky simple shapes, warm orange and teal palette, soft painterly lighting, three-quarter top-down view. No text, no logo, no interface.';
const WARDEN = 'a frontier railway warden in a wide-brimmed dark brown hat, long teal duster coat and bright red bandana, carrying a lever-action rifle';
const JACKALS = 'bandits in maroon hoods with bone-white jackal skull masks';

// name: [aspect ratio, output width, prompt]
export const ART = {
  title: ['9:16', 900, `Vertical composition. ${WARDEN}, seen from behind, standing on the dusty main street of a canyon mining town at sunset. Red plank buildings with rusty tin roofs, a wooden water tower, railway tracks leading into a glowing orange canyon, hanging oil lanterns, long warm shadows, dust in the air. Far down the street, three ${JACKALS}. The lower third of the picture is darker, quiet foreground ground. ${STYLE}`],
  'title-wide': ['16:9', 1280, `Wide composition. On the right, ${WARDEN}, seen from behind, looking down the dusty main street of a canyon mining town at sunset: red plank buildings with rusty tin roofs, a wooden water tower, railway tracks leading into a glowing orange canyon, hanging oil lanterns, long warm shadows. Far away, three ${JACKALS}. The left third of the picture is darker and quiet, a shadowed canyon wall. ${STYLE}`],
  'dry-run': ['16:9', 800, `A small railway depot in a desert canyon at bright noon: a long red plank depot building with a flat rusty tin roof, a dusty teal flatbed truck with a tan canvas tarp, wooden crates, red fuel barrels, sandbag walls, a saguaro cactus, cracked clay ground. Two ${JACKALS} stand guard. ${STYLE}`],
  payroll: ['16:9', 800, `A frontier rail yard at dusk: two railway tracks crossing cracked ground, iron mine carts heaped with copper ore, a square compound of red plank walls with a heavy iron strongbox glowing inside it, stacked crates, long orange shadows under a purple sky. ${JACKALS} patrol between the tracks. ${STYLE}`],
  'lights-out': ['16:9', 800, `A bandit camp in a canyon at night: patched canvas tents, campfires, piles of red jerrycans and fuel drums, hanging oil lanterns casting warm pools of light on blue moonlit ground, a dead twisted tree. ${JACKALS} sit by the fires. Deep blue night with warm orange lights. ${STYLE}`],
  canary: ['16:9', 800, `A pale limestone quarry in morning haze: mine carts on short rails, wooden kegs and crates, a plank-walled pen where a bearded miner in a yellow mining helmet and blue overalls sits tied up, guarded by ${JACKALS}. Soft pale light, dusty air. ${STYLE}`],
  'last-train': ['16:9', 800, `A frontier railway station at dusk: a black steam locomotive with a glowing headlamp pulling in beside a red plank station building, sandbag barricades on the platform, ${WARDEN} crouched behind them, and ${JACKALS} closing in from both sides. Orange sunset, long shadows, steam. ${STYLE}`],
  foundry: ['16:9', 800, `An iron foundry yard in a canyon at night, lit by the orange glow of molten metal and sparks. In the centre stands a towering bandit boss in heavy black scrap-iron armor with spiked shoulder plates, a furnace helmet with one glowing orange eye slit and two smokestack pipes on his back. Small in the foreground, ${WARDEN} faces him. ${STYLE}`],
};

function curl(args) { return execFileSync('curl', ['-sS', '-m', '120', '-H', `Authorization: Key ${KEY}`, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }); }
const read = () => (fs.existsSync(TASKS) ? JSON.parse(fs.readFileSync(TASKS, 'utf8')) : {});
const write = (t) => fs.writeFileSync(TASKS, `${JSON.stringify(t, null, 1)}\n`);
const status = (id) => JSON.parse(curl([`${API}/requests/${id}/status`]));

const [cmd, ...rest] = process.argv.slice(2);
const tasks = read();
if (cmd === 'submit') {
  for (const [name, [aspect, , prompt]] of Object.entries(ART)) {
    if (rest.length ? !rest.includes(name) : tasks[name]) continue;
    const res = JSON.parse(curl(['-X', 'POST', `${API}/${MODEL}`, '-H', 'Content-Type: application/json', '-d', JSON.stringify({ prompt, aspect_ratio: aspect })]));
    if (!res.request_id) { console.log(name, 'not accepted:', JSON.stringify(res).slice(0, 300)); continue; }
    tasks[name] = { request: res.request_id, model: MODEL };
    write(tasks);
    console.log(name, res.request_id);
  }
} else if (cmd === 'status') {
  for (const [name, t] of Object.entries(tasks)) {
    const s = status(t.request);
    if (s.images?.[0]?.url) { t.url = s.images[0].url; write(tasks); }
    console.log(name, s.status, t.url || '');
  }
} else if (cmd === 'fetch') {
  const rawDir = rest[0];
  if (!rawDir) { console.log('usage: art.mjs fetch <raw-dir>'); process.exit(1); }
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, t] of Object.entries(tasks)) {
    if (!ART[name]) continue;
    if (!t.url) { const s = status(t.request); if (s.images?.[0]?.url) { t.url = s.images[0].url; write(tasks); } else { console.log(name, s.status); continue; } }
    const raw = path.join(rawDir, `${name}.png`), out = path.join(outDir, `${name}.jpg`);
    // the picture host takes no key: fetch it without the Authorization header
    if (!fs.existsSync(raw)) execFileSync('curl', ['-sS', '-f', '-m', '180', '-o', raw, t.url]);
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-vf', `scale=${ART[name][1]}:-2:flags=lanczos`, '-q:v', '4', out]);
    console.log(name, (fs.statSync(out).size / 1024).toFixed(0), 'KB');
  }
  // the game reads this list to know which pictures exist
  const list = {};
  for (const name of Object.keys(ART)) if (fs.existsSync(path.join(outDir, `${name}.jpg`))) list[name] = `${name}.jpg`;
  if (!list.title && fs.existsSync(path.join(outDir, 'title.jpg'))) list.title = 'title.jpg';
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(list, null, 1)}\n`);
} else console.log('usage: art.mjs submit|status|fetch');
