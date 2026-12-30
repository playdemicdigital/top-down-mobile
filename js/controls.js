// Input. Touch: the left half of the screen is a floating move stick, the right half a floating
// aim stick that fires while it is pushed. Action buttons are ordinary DOM buttons marked with
// data-act. Keyboard and mouse: WASD, mouse aims, left button fires, R reload, Q swap,
// Space dash, G dynamite, E medkit, Esc pause.
const DEAD = 0.14;
const FIRE_AT = 0.32;

export function createControls(surface, hud) {
  const state = {
    move: { x: 0, y: 0 },            // screen space: +x right, +y down, length 0..1
    aim: { x: 0, y: 0, mag: 0, active: false },
    mouse: { x: 0, y: 0, down: false, seen: false },
    touch: false,
    enabled: false,
    pressed: new Set(),
    keys: new Set(),
    script: null,
  };

  const sticks = {
    move: { el: hud.querySelector('#stick-move'), id: null, ox: 0, oy: 0, x: 0, y: 0 },
    aim: { el: hud.querySelector('#stick-aim'), id: null, ox: 0, oy: 0, x: 0, y: 0 },
  };
  const radius = () => Math.max(44, Math.min(64, Math.min(innerWidth, innerHeight) * 0.13));

  function place(stick, show) {
    const el = stick.el;
    if (!el) return;
    const r = radius();
    el.style.setProperty('--r', `${r}px`);
    if (show) {
      el.classList.add('live');
      el.style.left = `${stick.ox}px`; el.style.top = `${stick.oy}px`;
      el.style.setProperty('--kx', `${stick.x * r}px`); el.style.setProperty('--ky', `${stick.y * r}px`);
    } else {
      el.classList.remove('live');
      el.style.left = ''; el.style.top = '';
      el.style.setProperty('--kx', '0px'); el.style.setProperty('--ky', '0px');
    }
  }

  function update(stick, e) {
    const r = radius();
    let dx = (e.clientX - stick.ox) / r, dy = (e.clientY - stick.oy) / r;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      // let the base follow a thumb that drags past the rim
      stick.ox += (dx - dx / len) * r; stick.oy += (dy - dy / len) * r;
      dx /= len; dy /= len;
    }
    stick.x = dx; stick.y = dy;
    place(stick, true);
  }

  function down(e) {
    if (!state.enabled) return;
    if (e.pointerType === 'mouse') {
      state.mouse.seen = true; state.mouse.x = e.clientX; state.mouse.y = e.clientY;
      if (e.button === 0) state.mouse.down = true;
      if (e.button === 2) state.pressed.add('dash');
      return;
    }
    state.touch = true;
    const which = e.clientX < innerWidth * 0.5 ? 'move' : 'aim';
    const stick = sticks[which];
    if (stick.id !== null) return;
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = 0; stick.y = 0;
    try { surface.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    place(stick, true);
    e.preventDefault();
  }
  function move(e) {
    if (e.pointerType === 'mouse') { state.mouse.seen = true; state.mouse.x = e.clientX; state.mouse.y = e.clientY; return; }
    for (const stick of Object.values(sticks)) if (stick.id === e.pointerId) { update(stick, e); e.preventDefault(); }
  }
  function up(e) {
    if (e.pointerType === 'mouse') { if (e.button === 0) state.mouse.down = false; return; }
    for (const stick of Object.values(sticks)) {
      if (stick.id === e.pointerId) { stick.id = null; stick.x = 0; stick.y = 0; place(stick, false); }
    }
  }
  surface.addEventListener('pointerdown', down);
  surface.addEventListener('pointermove', move);
  surface.addEventListener('pointerup', up);
  surface.addEventListener('pointercancel', up);
  surface.addEventListener('contextmenu', (e) => e.preventDefault());
  surface.addEventListener('wheel', (e) => { if (state.enabled && Math.abs(e.deltaY) > 20) state.pressed.add('swap'); }, { passive: true });

  // action buttons
  for (const btn of hud.querySelectorAll('[data-act]')) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.pointerType !== 'mouse') state.touch = true;
      state.pressed.add(btn.dataset.act);
      btn.classList.add('down');
    });
    const release = () => btn.classList.remove('down');
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointerleave', release);
    btn.addEventListener('pointercancel', release);
  }

  const KEYS = { KeyR: 'reload', KeyQ: 'swap', Tab: 'swap', Space: 'dash', ShiftLeft: 'dash', KeyG: 'dynamite', KeyE: 'medkit', KeyH: 'medkit', Escape: 'pause', KeyP: 'pause' };
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    state.keys.add(e.code);
    if (state.enabled && KEYS[e.code]) { state.pressed.add(KEYS[e.code]); e.preventDefault(); }
    else if (KEYS[e.code] === 'pause') state.pressed.add('pause');
  });
  addEventListener('keyup', (e) => state.keys.delete(e.code));
  addEventListener('blur', () => { state.keys.clear(); state.mouse.down = false; });

  /** Refresh move and aim from the sticks and keys. Call once per frame. */
  state.poll = () => {
    let mx = sticks.move.x, my = sticks.move.y;
    const k = state.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
    let len = Math.hypot(mx, my);
    if (len < DEAD) { mx = 0; my = 0; } else if (len > 1) { mx /= len; my /= len; }
    state.move.x = mx; state.move.y = my;

    const ax = sticks.aim.x, ay = sticks.aim.y;
    len = Math.hypot(ax, ay);
    state.aim.active = sticks.aim.id !== null && len > DEAD;
    state.aim.mag = len;
    if (state.aim.active) { state.aim.x = ax / len; state.aim.y = ay / len; }
    state.fire = (state.aim.active && len > FIRE_AT) || (state.mouse.down && !state.touch);
    if (state.script) state.script(state);          // scripted play for tests (tools/play.cjs)
    return state;
  };
  /** True once for each press of an action. */
  state.take = (name) => state.pressed.delete(name);
  state.setEnabled = (on) => {
    state.enabled = on;
    if (!on) {
      for (const stick of Object.values(sticks)) { stick.id = null; stick.x = 0; stick.y = 0; place(stick, false); }
      state.mouse.down = false; state.pressed.clear();
    }
  };
  state.vibrate = (ms) => { try { navigator.vibrate?.(ms); } catch { /* not allowed here */ } };
  return state;
}
