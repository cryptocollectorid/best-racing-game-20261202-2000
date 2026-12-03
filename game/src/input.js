// Keyboard and mouse. Arrows or WASD drive; Space or Enter confirms; P or Escape
// pauses; M mutes. The mouse only clicks menu buttons, so a race is never steered
// by accident. Every action is edge-triggered: takeActions returns what was pressed
// since the last call, then clears it.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;

const KEYMAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  /** The latest click in logical canvas pixels, or null when none is waiting. */
  let click = null;

  function onKeyDown(event) {
    const mapped = KEYMAP[event.code];
    if (mapped) {
      keys.add(mapped);
      event.preventDefault();
      return;
    }
    if (event.code === 'Space' || event.code === 'Enter') {
      actions |= ACTION_CONFIRM;
      event.preventDefault();
    } else if (event.code === 'KeyP' || event.code === 'Escape') {
      actions |= ACTION_PAUSE;
    } else if (event.code === 'KeyM') {
      actions |= ACTION_MUTE;
    }
  }

  function onKeyUp(event) {
    const mapped = KEYMAP[event.code];
    if (mapped) keys.delete(mapped);
  }

  function onPointerDown(event) {
    const rect = canvas.getBoundingClientRect();
    click = {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onPointerDown);

  return {
    /** The player's drive input this frame: throttle -1..1, steer -1..1. */
    direction() {
      const throttle = (keys.has('up') ? 1 : 0) + (keys.has('down') ? -1 : 0);
      const steer = (keys.has('left') ? -1 : 0) + (keys.has('right') ? 1 : 0);
      return { throttle, steer };
    },
    /** Actions pressed since the last call; the call clears them. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The latest click, or null; the call clears it. */
    takeClick() {
      const taken = click;
      click = null;
      return taken;
    },
    /** True while the named key is held. */
    held(name) {
      return keys.has(name);
    },
  };
}
