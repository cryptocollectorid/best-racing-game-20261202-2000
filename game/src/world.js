// The race itself: the grid, the countdown lights, lap and checkpoint counting,
// car-to-car bumps, boost pads, skid marks and dust. The world advances in fixed
// steps and knows nothing about the screen; the renderer reads its state.

import { BOOST_SECONDS, GRID_SIZE, RACE_LAPS } from './config.js';
import { buildTrack, progressOf } from './track.js';
import { CAR_RADIUS, createCar, isDrifting, stepCar } from './car.js';
import { driveAutopilot, driveRival, racePosition } from './ai.js';

export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_RACING = 'racing';
export const PHASE_DONE = 'done';

/** Countdown light timings, in seconds from the start of the countdown. */
export const LIGHT_TIMES = [0, 0.7, 1.4, 2.1];
/** The race goes green this far into the countdown. */
export const GREEN_AT = 2.1;

const CHECKPOINTS = [0.25, 0.5, 0.75];
const MAX_PARTICLES = 320;
const MAX_SKIDS = 600;

/**
 * A fresh race on `trackDef` with the player's `carDef` and the rival list.
 * `random` seeds the grid jitter and the scenery. The player starts last on the
 * grid so there is always a race to win.
 */
export function createWorld(trackDef, carDef, rivals, random) {
  const track = buildTrack(trackDef, random);
  const world = {
    track,
    cars: [],
    player: null,
    phase: PHASE_COUNTDOWN,
    time: 0,
    raceMs: 0,
    countdown: 0,
    particles: [],
    skids: [],
    random,
    /** The last lap time shown as a flash message, with its expiry. */
    lapFlash: null,
    /** Position the player held at the moment the race ended. */
    finalPosition: 0,
  };
  resetRace(world, carDef, rivals);
  return world;
}

/** Put every car back on the grid behind the start line and restart the lights. */
export function resetRace(world, carDef, rivals) {
  const track = world.track;
  const start = track.samples[track.startIndex];
  const normalX = Math.cos(start.angle + Math.PI / 2);
  const normalY = Math.sin(start.angle + Math.PI / 2);
  const backX = Math.cos(start.angle);
  const backY = Math.sin(start.angle);
  world.cars = [];
  world.particles = [];
  world.skids = [];
  world.phase = PHASE_COUNTDOWN;
  world.time = 0;
  world.raceMs = 0;
  world.countdown = 0;
  world.lapFlash = null;
  world.finalPosition = 0;

  const entries = [
    { def: carDef, name: 'You', isPlayer: true },
    ...rivals.map((rival, i) => ({
      def: { ...carDef, name: rival.name, color: rival.color, skill: rival.skill },
      name: rival.name,
      isPlayer: false,
      lane: i,
    })),
  ];
  // Grid order: rivals first, player last. Two cars per row, rows 70 px apart,
  // each row a little further back from the line.
  const order = [entries[1], entries[2], entries[3], entries[0]];
  order.forEach((entry, gridSlot) => {
    const row = Math.floor(gridSlot / 2);
    const side = gridSlot % 2 === 0 ? -1 : 1;
    const back = 60 + row * 78;
    const x = start.x - backX * back + normalX * side * 30;
    const y = start.y - backY * back + normalY * side * 30;
    const car = createCar(entry.def, x, y, start.angle);
    car.isPlayer = entry.isPlayer;
    car.lane = entry.lane ?? 0;
    car.sample = (track.startIndex - Math.floor(back / (track.length / track.samples.length)) + track.samples.length) % track.samples.length;
    car.lapStartMs = 0;
    world.cars.push(car);
    if (entry.isPlayer) world.player = car;
  });
}

/**
 * Advance the world one fixed step. `drive` is the player's { throttle, steer }
 * (ignored until the lights go green, and after the player finishes). Returns an
 * event bitmask: EVENT_LAP when the player completes a lap, EVENT_FINISH when the
 * player crosses the line for the last time.
 */
export const EVENT_LAP = 1;
export const EVENT_FINISH = 2;

export function stepWorld(world, drive, dt) {
  world.time += dt;
  let events = 0;
  if (world.phase === PHASE_COUNTDOWN) {
    world.countdown += dt;
    if (world.countdown >= GREEN_AT) {
      world.phase = PHASE_RACING;
      for (const car of world.cars) car.lapStartMs = 0;
    }
    return events;
  }
  if (world.phase === PHASE_RACING) world.raceMs += dt * 1000;

  const playerProgress = (world.player.lap - 1) + progressOf(world.track, world.player.sample);
  for (const car of world.cars) {
    if (car.finished) {
      // A finished car keeps cruising so it clears the line instead of parking on it.
      const cruise = car.isPlayer
        ? driveAutopilot(car, world.track, dt)
        : driveRival(car, world.track, playerProgress, dt);
      stepCar(car, { throttle: Math.min(cruise.throttle, 0.45), steer: cruise.steer }, world.track, dt);
      continue;
    }
    const input = car.isPlayer
      ? world.phase === PHASE_RACING
        ? drive
        : { throttle: 0, steer: 0 }
      : driveRival(car, world.track, playerProgress, dt);
    const before = progressOf(world.track, car.sample);
    stepCar(car, input, world.track, dt);
    const after = progressOf(world.track, car.sample);
    updateLap(world, car, before, after);
    if (car.isPlayer && car.finished) events |= EVENT_FINISH;
    else if (car.isPlayer && car.justLapped) events |= EVENT_LAP;
    car.justLapped = false;
  }

  collideCars(world);
  boostPads(world);
  updateSkidsAndDust(world, dt);

  if (world.phase === PHASE_RACING && world.cars.every((car) => car.finished)) {
    world.phase = PHASE_DONE;
  }
  if (world.phase === PHASE_DONE && world.finalPosition === 0) {
    world.finalPosition = racePosition(world.cars, world.track).indexOf(world.player) + 1;
  }
  return events;
}

/** Lap and checkpoint counting for one car. Crossing the line only counts when
 *  the car has passed every checkpoint since the line: cutting a corner cannot
 *  steal a lap, and driving backwards cannot either. */
function updateLap(world, car, before, after) {
  const wrapped = after < before - 0.5;
  for (let i = 0; i < CHECKPOINTS.length; i += 1) {
    if (!car.checkpoints[i]) {
      if (before < CHECKPOINTS[i] && after >= CHECKPOINTS[i]) car.checkpoints[i] = true;
      if (wrapped && CHECKPOINTS[i] > before) car.checkpoints[i] = true;
    }
  }
  car.wrongWay = after < before - 0.02 && !wrapped && car.speed > 60;
  if (!wrapped) return;
  if (!car.checkpoints.every(Boolean)) return;
  car.checkpoints = CHECKPOINTS.map(() => false);
  const lapMs = world.raceMs - car.lapStartMs;
  car.lapTimes.push(lapMs);
  car.lapStartMs = world.raceMs;
  car.lap += 1;
  if (car.isPlayer && car.lap <= RACE_LAPS) {
    world.lapFlash = { text: `Lap ${car.lap} — ${formatMs(lapMs)}`, until: world.time + 2.5 };
    car.justLapped = true;
  }
  if (car.lap > RACE_LAPS) {
    car.finished = true;
    car.finishMs = world.raceMs;
    if (car.isPlayer) {
      world.lapFlash = { text: `Finished — ${formatMs(world.raceMs)}`, until: world.time + 4 };
    }
  }
}

/** Push overlapping cars apart and trade a little speed along the contact normal. */
function collideCars(world) {
  const cars = world.cars;
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const min = CAR_RADIUS * 2;
      if (dist === 0 || dist >= min) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const push = (min - dist) / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
      const along = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (along < 0) {
        const impulse = -along * 0.4;
        a.vx -= nx * impulse;
        a.vy -= ny * impulse;
        b.vx += nx * impulse;
        b.vy += ny * impulse;
      }
    }
  }
}

/** A car over a boost pad gets a push and a burst of sparks. */
function boostPads(world) {
  for (const car of world.cars) {
    if (car.finished || car.boost > 0.3) continue;
    for (const pad of world.track.pads) {
      const dx = car.x - pad.x;
      const dy = car.y - pad.y;
      if (Math.abs(dx * Math.cos(pad.angle) + dy * Math.sin(pad.angle)) < 26 && Math.abs(-dx * Math.sin(pad.angle) + dy * Math.cos(pad.angle)) < 56) {
        car.boost = BOOST_SECONDS;
        spawnSparks(world, car);
        break;
      }
    }
  }
}

function spawnSparks(world, car) {
  for (let i = 0; i < 14; i += 1) {
    const angle = world.random() * Math.PI * 2;
    const speed = 60 + world.random() * 160;
    addParticle(world, {
      x: car.x - Math.cos(car.angle) * 20,
      y: car.y - Math.sin(car.angle) * 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.4 + world.random() * 0.3,
      maxLife: 0.7,
      size: 2 + world.random() * 3,
      color: world.random() < 0.5 ? '#37d6ff' : '#ffd23d',
    });
  }
}

function addParticle(world, particle) {
  if (world.particles.length >= MAX_PARTICLES) world.particles.shift();
  world.particles.push(particle);
}

/** Skid marks behind sliding cars, dust behind cars on the grass, sparks behind boosts. */
function updateSkidsAndDust(world, dt) {
  for (const car of world.cars) {
    if (car.finished) continue;
    if (isDrifting(car)) {
      const backX = Math.cos(car.angle);
      const backY = Math.sin(car.angle);
      const sideX = Math.cos(car.angle + Math.PI / 2);
      const sideY = Math.sin(car.angle + Math.PI / 2);
      for (const side of [-1, 1]) {
        world.skids.push({
          x: car.x - backX * 16 + sideX * side * 10,
          y: car.y - backY * 16 + sideY * side * 10,
          angle: car.angle,
          life: 5,
        });
      }
      if (world.skids.length > MAX_SKIDS) world.skids.splice(0, world.skids.length - MAX_SKIDS);
    }
    if (car.offroad && car.speed > 120 && world.random() < 0.5) {
      addParticle(world, {
        x: car.x + (world.random() - 0.5) * 20,
        y: car.y + (world.random() - 0.5) * 20,
        vx: (world.random() - 0.5) * 40,
        vy: (world.random() - 0.5) * 40 - 20,
        life: 0.5 + world.random() * 0.4,
        maxLife: 0.9,
        size: 4 + world.random() * 5,
        color: '#cbb98f',
      });
    }
    if (car.boost > 0) {
      addParticle(world, {
        x: car.x - Math.cos(car.angle) * 24,
        y: car.y - Math.sin(car.angle) * 24,
        vx: -Math.cos(car.angle) * 120 + (world.random() - 0.5) * 60,
        vy: -Math.sin(car.angle) * 120 + (world.random() - 0.5) * 60,
        life: 0.25,
        maxLife: 0.25,
        size: 3 + world.random() * 3,
        color: '#ff9f2e',
      });
    }
  }
  for (let i = world.particles.length - 1; i >= 0; i -= 1) {
    const p = world.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) world.particles.splice(i, 1);
  }
  for (let i = world.skids.length - 1; i >= 0; i -= 1) {
    world.skids[i].life -= dt;
    if (world.skids[i].life <= 0) world.skids.splice(i, 1);
  }
}

/** The player's live standing, 1..GRID_SIZE. */
export function playerPosition(world) {
  return racePosition(world.cars, world.track).indexOf(world.player) + 1;
}

/** Best lap of the player in this race, in milliseconds, or null. */
export function playerBestLap(world) {
  if (world.player.lapTimes.length === 0) return null;
  return Math.min(...world.player.lapTimes);
}

/** Format milliseconds as M:SS.mmm. */
export function formatMs(ms) {
  const total = Math.max(0, Math.round(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export { GRID_SIZE };
