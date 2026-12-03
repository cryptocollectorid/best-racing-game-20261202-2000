// Boot and the one loop: input is read every frame, the world advances in fixed
// 1/60 s steps (several in a slow frame, none in a fast one), and the renderer
// paints what is there. The game moves between five screens: title, countdown,
// play, paused and results.
//
// ?seed=N fixes the race (rivals' lanes, scenery and dust). ?shot=menu|start|play|
// finish (with &seed=N) stages that scene instead of running the loop, paints it
// twice and sets window.__shotReady for a screenshot.

import { BEST_KEY, CARS, RIVALS, STEP, TRACKS } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_FINISH, EVENT_LAP, PHASE_RACING, playerPosition, stepWorld, formatMs } from './world.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { MENU, SCREEN_COUNTDOWN, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_RESULTS, SCREEN_TITLE, createRenderer } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || null;
  } catch {
    return null;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best lap then lasts this visit only.
  }
}

function inside(click, rect) {
  return click && click.x >= rect.x && click.x <= rect.x + rect.w && click.y >= rect.y && click.y <= rect.y + rect.h;
}

/** A staged screenshot scene: paint it twice, then tell the screenshotter it is ready. */
function runShot(name) {
  const scene = stageShot(name, TRACKS[0], CARS[0], RIVALS, createRandom(seed));
  let painted = 0;
  function paint() {
    renderer.draw({ world: scene.world, screen: scene.screen, trackIndex: 0, carIndex: 0, bestLapMs: readBest() });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let trackIndex = 0;
  let carIndex = 0;
  let world = createWorld(TRACKS[trackIndex], CARS[carIndex], RIVALS, createRandom(seed));
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let lastBeepCount = 0;

  // Screen readers (and anyone watching the page's text) hear the screen changes.
  function announce(message) {
    status.textContent = message;
  }

  function startRace() {
    world = createWorld(TRACKS[trackIndex], CARS[carIndex], RIVALS, createRandom(seed));
    accumulator = 0;
    lastBeepCount = 0;
    screen = SCREEN_COUNTDOWN;
    announce(`Racing on ${TRACKS[trackIndex].name} in the ${CARS[carIndex].name}. Lights out soon.`);
  }

  function backToTitle() {
    world = createWorld(TRACKS[trackIndex], CARS[carIndex], RIVALS, createRandom(seed));
    screen = SCREEN_TITLE;
    announce('Track menu.');
  }

  function finishRace() {
    screen = SCREEN_RESULTS;
    const bestLap = Math.min(...world.player.lapTimes);
    if (best === null || bestLap < best) {
      best = bestLap;
      saveBest(best);
    }
    audio.fanfare();
    announce(`Race over. You finished ${playerPosition(world)} of 4. Best lap ${formatMs(bestLap)}.`);
  }

  function handleTitleClick(click) {
    if (!click) return;
    TRACKS.forEach((_, i) => {
      if (inside(click, MENU.trackCards[i])) {
        trackIndex = i;
        world = createWorld(TRACKS[trackIndex], CARS[carIndex], RIVALS, createRandom(seed));
      }
    });
    CARS.forEach((_, i) => {
      if (inside(click, MENU.carCards[i])) carIndex = i;
    });
    if (inside(click, MENU.start)) startRace();
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (actions & ACTION_CONFIRM) audio.unlock();
    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_CONFIRM) startRace();
      return;
    }
    if (screen === SCREEN_RESULTS) {
      if (actions & ACTION_CONFIRM) startRace();
      return;
    }
    if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Racing.');
    }
  }

  function handleClicks() {
    const click = input.takeClick();
    if (!click) return;
    audio.unlock();
    if (screen === SCREEN_TITLE) handleTitleClick(click);
    else if (screen === SCREEN_RESULTS) startRace();
    else if (screen === SCREEN_PAUSED) screen = SCREEN_PLAY;
  }

  function step() {
    handleActions();
    handleClicks();
    if (screen === SCREEN_TITLE) return;
    if (screen === SCREEN_PAUSED) return;
    if (screen === SCREEN_RESULTS) return;
    const events = stepWorld(world, input.direction(), STEP);
    if (screen === SCREEN_COUNTDOWN) {
      const lit = Math.floor(world.countdown / 0.7) + 1;
      if (lit > lastBeepCount && lit <= 4) {
        audio.countdownBeep(lit === 4);
        lastBeepCount = lit;
      }
      if (world.phase === PHASE_RACING) screen = SCREEN_PLAY;
    }
    if (events & EVENT_LAP) announce(`Lap ${world.player.lap} of 3.`);
    if (events & EVENT_FINISH) finishRace();
    audio.update(world.player.speed, world.player.slip, world.phase === PHASE_RACING);
  }

  function frame(now) {
    const elapsed = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    accumulator += elapsed;
    let guard = 0;
    while (accumulator >= STEP && guard < 8) {
      step();
      accumulator -= STEP;
      guard += 1;
    }
    if (guard === 8) accumulator = 0;
    renderer.draw({ world, screen, trackIndex, carIndex, bestLapMs: best });
    requestAnimationFrame(frame);
  }

  // T returns to the menu from the results screen; it is read as a keydown here
  // because the input module only tracks the driving keys.
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyT' && screen === SCREEN_RESULTS) backToTitle();
  });

  announce('Sunset Coast Grand Prix. Pick a track and a car, then start the race.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
