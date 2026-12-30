// The list of 3D assets Tripo generates for the game, with the prompt for each and how the
// converter should pose it. Used by tools/tripo.mjs (submit) and tools/convert-models.mjs.
//
// kind: 'rig'    a character: rigged and animated by Tripo, written as <name>.rig.json
//       'static' anything else: written as <name>.mesh.json
// fit:  which extent becomes 1 unit after conversion ('height', 'width' = longest ground side)
// yaw:  degrees about +Y applied so the model faces +Z (set after looking at tools/preview.html);
//       roll (about Z) and tilt (about X) are applied before it. Characters find their own yaw
//       from their feet. clips: which Tripo animation presets a character gets.
// grip: for weapons, where the trigger hand holds it along the barrel (z, in the 1-unit-long model).

const CHARACTER = 'Full body game character standing in A-pose with both arms held out away from the body, legs slightly apart, empty hands, facing forward, symmetrical. Stylized low-poly mobile game character, chunky cartoon proportions with big boots and big hands, hand-painted flat colors, clean simple shapes, matte.';
const PROP = 'Stylized low-poly mobile game asset, chunky cartoon proportions, hand-painted flat colors with soft gradients, clean simple shapes, matte, single object, no ground base.';
const WEAPON = 'A single weapon, side view, stylized low-poly mobile game asset, chunky oversized proportions, hand-painted flat colors, clean simple shapes, matte, no hands, no base.';

export const MODEL_VERSION = 'v3.0-20250812';

export const ASSETS = {
  // ---- characters (rigged) ----
  warden: { kind: 'rig', faces: 6000, tex: 512, prompt: `A frontier ranger hero: wide-brimmed dark brown hat, long teal duster coat with brass buttons, bright red bandana around the neck, tan trousers, heavy leather boots and gloves, leather bandolier across the chest, small bedroll backpack. ${CHARACTER}` },
  jackal: { kind: 'rig', clips: ['idle', 'run', 'walk', 'shoot'], faces: 6000, tex: 512, prompt: `A scrappy desert bandit: maroon hooded short poncho, bone-white jackal skull mask covering the face, torn grey trousers, cloth-wrapped forearms, belt with pouches, dusty boots. ${CHARACTER}` },
  bruiser: { kind: 'rig', clips: ['idle', 'run', 'walk', 'shoot'], faces: 6000, tex: 512, prompt: `A huge heavyset bandit brute: bald head with a riveted steel welding mask, mustard yellow sleeveless shirt, rusty iron shoulder plates and an iron belly plate, very thick arms, heavy boots. ${CHARACTER}` },
  sharpshooter: { kind: 'rig', clips: ['idle', 'run', 'walk', 'shoot'], faces: 6000, tex: 512, prompt: `A tall lanky bandit sharpshooter: long dark green hooded cloak, round brass goggles, dark face wrap, slim brown trousers, tall boots, ammunition belt across the chest. ${CHARACTER}` },
  foreman: { kind: 'rig', clips: ['idle', 'run', 'walk', 'shoot'], faces: 7000, tex: 512, prompt: `A towering bandit boss in heavy black scrap-iron armor: furnace helmet with a glowing orange eye slit and two smokestack pipes on the back, huge spiked shoulder pauldrons, orange hazard stripes, chain belt, armored gauntlets and boots. ${CHARACTER}` },
  miner: { kind: 'rig', clips: ['idle', 'run'], faces: 5000, tex: 512, prompt: `A friendly frontier miner: yellow mining helmet with a headlamp, blue overalls over a white shirt, big brown beard, rubber boots, work gloves. ${CHARACTER}` },

  // ---- props ----
  crate: { kind: 'static', faces: 2000, tex: 256, fit: 'height', prompt: `A sturdy wooden supply crate with iron corner brackets and a stenciled white star on the side. ${PROP}` },
  barrel: { kind: 'static', faces: 2000, tex: 256, fit: 'height', prompt: `A dented red metal fuel drum barrel with a yellow hazard stripe and a flame warning symbol. ${PROP}` },
  keg: { kind: 'static', roll: 90, faces: 2000, tex: 256, fit: 'height', prompt: `A wooden barrel with dark iron hoops and weathered oak planks. ${PROP}` },
  truck: { kind: 'static', yaw: -90, faces: 6000, tex: 512, fit: 'width', prompt: `A rusty vintage flatbed cargo truck with a rounded cab, dusty teal paint, cargo bed covered by a tan canvas tarp tied with ropes, chunky tires. ${PROP}` },
  cactus: { kind: 'static', faces: 2500, tex: 256, fit: 'height', prompt: `A tall saguaro cactus with three arms and small pink flowers on top. ${PROP}` },
  rock: { kind: 'static', faces: 2500, tex: 512, fit: 'width', prompt: `A cluster of layered orange sandstone desert boulders with flat tops. ${PROP}` },
  lamp: { kind: 'static', yaw: 90, faces: 2000, tex: 256, fit: 'height', prompt: `A crooked thick wooden post with an iron bracket holding a glowing oil lantern. ${PROP}` },
  sandbags: { kind: 'static', yaw: 90, faces: 3000, tex: 256, fit: 'width', prompt: `A low straight barricade wall of stacked burlap sandbags, three rows high. ${PROP}` },
  tent: { kind: 'static', faces: 3000, tex: 512, fit: 'width', prompt: `A patched canvas ridge tent of a bandit camp, tan cloth with maroon patches, wooden poles and ropes, open front flap. ${PROP}` },
  tower: { kind: 'static', faces: 4000, tex: 512, fit: 'height', prompt: `A wooden frontier water tower: round plank tank with iron bands and a conical tin roof, standing on four cross-braced timber legs. ${PROP}` },
  shack: { kind: 'static', faces: 5000, tex: 512, fit: 'width', prompt: `A small wooden frontier shack with vertical red-brown plank walls, a rusty corrugated tin roof, a blue door, one boarded window and a stovepipe chimney. ${PROP}` },
  depot: { kind: 'static', faces: 6000, tex: 512, fit: 'width', prompt: `A long rectangular frontier railway depot warehouse: a simple box-shaped building with a perfectly rectangular floor plan, red plank walls on all four sides, a low gabled rusty corrugated tin roof, a big sliding door in the middle of the long front wall and a few wooden boxes by the wall. ${PROP}` },
  minecart: { kind: 'static', faces: 3000, tex: 256, fit: 'width', prompt: `An iron mine cart heaped with glinting copper ore chunks, on four small iron wheels. ${PROP}` },
  deadtree: { kind: 'static', faces: 3000, tex: 256, fit: 'height', prompt: `A dead twisted desert tree with thick bare branches and a gnarled trunk. ${PROP}` },
  cache: { kind: 'static', faces: 4000, tex: 512, fit: 'width', prompt: `A bandit supply cache: a pile of red jerrycans, wooden dynamite boxes and oil drums strapped together with ropes on a pallet. ${PROP}` },
  strongbox: { kind: 'static', yaw: -90, faces: 2500, tex: 256, fit: 'width', prompt: `A heavy iron strongbox chest with rivets, a big brass padlock and a painted yellow stripe, closed lid. ${PROP}` },
  relic: { kind: 'static', yaw: -90, faces: 1500, tex: 256, fit: 'height', centre: true, prompt: `A collectible brass medallion: a thick round gear-toothed coin standing upright with an embossed sunburst star in the center, polished gold. ${PROP}` },
  medkit: { kind: 'static', yaw: -90, faces: 1500, tex: 256, fit: 'width', prompt: `A red leather field medic satchel with a white cross patch and brass buckles. ${PROP}` },
  ammo: { kind: 'static', yaw: -90, faces: 1500, tex: 256, fit: 'width', prompt: `An olive green metal ammunition box with an open lid showing rows of brass bullets. ${PROP}` },

  // ---- weapons (barrel ends up along +Z, 1 unit long) ----
  revolver: { kind: 'static', grip: -0.4, weapon: true, faces: 2000, tex: 256, fit: 'width', prompt: `A chunky six-shot frontier revolver with a brass frame and a dark wooden grip. ${WEAPON}` },
  smg: { kind: 'static', grip: -0.29, weapon: true, faces: 2000, tex: 256, fit: 'width', prompt: `A compact submachine gun with a round drum magazine, blued steel body and a wooden foregrip. ${WEAPON}` },
  shotgun: { kind: 'static', grip: -0.19, weapon: true, faces: 2000, tex: 256, fit: 'width', prompt: `A sawed-off double-barrel shotgun with a carved walnut stock and a brass trigger guard. ${WEAPON}` },
  rifle: { kind: 'static', grip: -0.19, yaw: 180, weapon: true, faces: 2000, tex: 256, fit: 'width', prompt: `A lever-action repeater rifle with a long barrel, walnut stock and brass receiver. ${WEAPON}` },
  longrifle: { kind: 'static', grip: -0.22, weapon: true, faces: 2500, tex: 256, fit: 'width', prompt: `A long sharpshooter rifle with a brass telescopic scope and a leather-wrapped wooden stock. ${WEAPON}` },
  launcher: { kind: 'static', grip: -0.16, weapon: true, faces: 2500, tex: 256, fit: 'width', prompt: `A stubby grenade launcher with a wide riveted iron barrel, a revolving drum, a wooden shoulder stock and a painted orange stripe. ${WEAPON}` },
};
