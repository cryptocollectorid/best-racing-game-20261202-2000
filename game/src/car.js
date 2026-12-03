// One car's physics. The model is arcade, not simulation: a velocity vector, a
// heading, and a grip factor that pulls the velocity toward the heading. Low grip
// lets the tail hang out through a corner (a drift you can see in the skid marks);
// high grip bites and turns. Off the road the car bogs down in grass, sand or gravel.

import { OFFROAD_DIST, ROAD_HALF } from './config.js';
import { distanceToCentreline, nearestSample } from './track.js';

/** Half the car's length and width, in world pixels (the car is 46 by 24). */
export const CAR_HALF_LENGTH = 23;
export const CAR_HALF_WIDTH = 12;

/** Collision radius used when two cars touch. */
export const CAR_RADIUS = 20;

export function createCar(spec, x, y, angle) {
  return {
    name: spec.name,
    color: spec.color,
    stripe: spec.stripe ?? '#22242a',
    topSpeed: spec.topSpeed,
    accel: spec.accel,
    grip: spec.grip,
    turn: spec.turn,
    skill: spec.skill ?? 1,
    x,
    y,
    angle,
    vx: 0,
    vy: 0,
    speed: 0,
    /** Signed sideways slip: large values mean the car is drifting. */
    slip: 0,
    offroad: false,
    boost: 0,
    /** Nearest centreline sample, kept between steps so the search stays cheap. */
    sample: 0,
    lap: 1,
    /** Furthest progress fraction reached on the current lap (0..1). */
    lapProgress: 0,
    /** Which quarter checkpoints of this lap the car has passed (one per CHECKPOINT). */
    checkpoints: [false, false, false],
    finished: false,
    finishMs: 0,
    lapTimes: [],
    lapStartMs: 0,
    wrongWay: false,
  };
}

/**
 * Advance one car by `dt` seconds. `drive` is { throttle: -1..1, steer: -1..1 }:
 * throttle 1 is full gas, -1 is brake (and reverse once stopped), steer -1 is left.
 * `track` is needed only to tell road from grass. Returns nothing; the car is mutated.
 */
export function stepCar(car, drive, track, dt) {
  const boostTop = car.boost > 0 ? 1.32 : 1;
  const boostAccel = car.boost > 0 ? 1.55 : 1;
  if (car.boost > 0) car.boost = Math.max(0, car.boost - dt);

  const forwardX = Math.cos(car.angle);
  const forwardY = Math.sin(car.angle);
  const forwardSpeed = car.vx * forwardX + car.vy * forwardY;
  const sideSpeed = -car.vx * forwardY + car.vy * forwardX;

  // Steering bites harder the faster the car goes, then fades near the top so the
  // car stays stable on a straight.
  const steerAuthority = Math.min(1, Math.abs(forwardSpeed) / 160);
  const direction = forwardSpeed >= 0 ? 1 : -1;
  car.angle += drive.steer * car.turn * steerAuthority * direction * dt;

  // Engine and brakes along the (new) heading.
  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  let engine = 0;
  if (drive.throttle > 0) engine = drive.throttle * car.accel * boostAccel;
  else if (drive.throttle < 0) {
    engine = forwardSpeed > 12 ? drive.throttle * car.accel * 1.9 : drive.throttle * car.accel * 0.55;
  }
  car.vx += nx * engine * dt;
  car.vy += ny * engine * dt;

  // Grip: bleed the sideways velocity away, at a rate set by the car's grip.
  // The bleed is what makes a low-grip car slide; the leftover is the drift.
  const gripRate = car.offroad ? 4.5 : 6 + car.grip * 7;
  const newForwardX = Math.cos(car.angle);
  const newForwardY = Math.sin(car.angle);
  const fwd = car.vx * newForwardX + car.vy * newForwardY;
  let side = -car.vx * newForwardY + car.vy * newForwardX;
  side *= Math.exp(-gripRate * dt);
  car.vx = newForwardX * fwd + -newForwardY * side;
  car.vy = newForwardY * fwd + newForwardX * side;
  car.slip = side;

  // Drag and rolling resistance, then the top speed.
  const drag = 0.22 + Math.max(0, Math.abs(fwd)) * 0.00042;
  car.vx *= Math.exp(-drag * dt);
  car.vy *= Math.exp(-drag * dt);
  const top = car.topSpeed * boostTop * (car.offroad ? 0.42 : 1);
  const current = Math.hypot(car.vx, car.vy);
  if (current > top) {
    car.vx *= top / current;
    car.vy *= top / current;
  }

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);

  // Road or grass? The distance to the centreline decides.
  const off = distanceToCentreline(track.samples, car.x, car.y, car.sample);
  car.offroad = off > OFFROAD_DIST + 4;
  car.sample = nearestSample(track, car.x, car.y, car.sample);
}

/** Speed in km/h for the HUD (0.32 km/h per px/s). */
export function kmh(car) {
  return Math.round(car.speed * 0.32);
}

/** Is the car sliding hard enough to leave skid marks and kick up dust? */
export function isDrifting(car) {
  return Math.abs(car.slip) > 130 && car.speed > 240;
}

export { ROAD_HALF };
