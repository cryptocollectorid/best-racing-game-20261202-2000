// The rival drivers. Each one chases a point on the racing line some way ahead of
// it, brakes for corners it can see coming, and keeps a little distance from the car
// in front. A rubber band keeps the field close: a rival far ahead of the player
// eases off, one far behind pushes a touch harder, so the race stays a race.

import { progressOf, wrapAngle } from './track.js';

/** How far ahead of itself, in seconds of travel, a rival aims. */
const LOOKAHEAD_SECONDS = 0.55;

/** A rival never aims for the exact centreline: each holds its own lane. */
export function rivalLaneOffset(index) {
  return [-26, 4, 26][index % 3];
}

/**
 * The drive input { throttle, steer } for `car` this step. `playerProgress` is the
 * player's lap progress (0..laps) so the rubber band knows who is ahead.
 */
export function driveRival(car, track, playerProgress, dt) {
  const samples = track.samples;
  const n = samples.length;
  const speed = Math.max(60, car.speed);
  const ahead = Math.floor((speed * LOOKAHEAD_SECONDS) / (track.length / n)) + 8;
  const targetIndex = (car.sample + ahead) % n;
  const target = samples[targetIndex];
  const lateral = rivalLaneOffset(car.lane ?? 0);
  const tx = target.x + Math.cos(target.angle + Math.PI / 2) * lateral;
  const ty = target.y + Math.sin(target.angle + Math.PI / 2) * lateral;

  const wantAngle = Math.atan2(ty - car.y, tx - car.x);
  const diff = wrapAngle(wantAngle - car.angle);
  let steer = Math.max(-1, Math.min(1, diff * 2.2));
  if (Math.abs(diff) > 1.2) steer = diff > 0 ? 1 : -1;

  // Brake for the corner ahead: look further down the road and find the sharpest
  // bend in the next stretch; the sharper it is, the slower the target speed.
  let maxCurve = 0;
  const scan = Math.floor((speed * 0.9) / (track.length / n)) + 20;
  for (let k = 6; k < scan; k += 4) {
    const c = samples[(car.sample + k) % n].curve;
    if (c > maxCurve) maxCurve = c;
  }
  let targetSpeed = car.topSpeed * car.skill;
  if (maxCurve > 0.0022) targetSpeed = Math.min(targetSpeed, 300);
  else if (maxCurve > 0.0014) targetSpeed = Math.min(targetSpeed, 430);
  else if (maxCurve > 0.0009) targetSpeed = Math.min(targetSpeed, 540);

  // Rubber band: within a lap of progress either way, ease or push a little.
  const myProgress = (car.lap - 1) + progressOf(track, car.sample);
  const gap = myProgress - playerProgress;
  if (gap > 0.25) targetSpeed *= 0.94;
  else if (gap < -0.25) targetSpeed *= 1.05;

  // If the car is pointing far from its target it is probably spun or stuck:
  // back off the gas and steer hard toward the road instead of ploughing on.
  const throttle = Math.abs(diff) > 1.9 ? 0.2 : speed < targetSpeed ? 1 : 0.25;
  return { throttle, steer };
}

/** The same driver, used by the screenshot autopilot to steer the player's car. */
export function driveAutopilot(car, track, dt) {
  return driveRival(car, track, (car.lap - 1) + progressOf(track, car.sample), dt);
}

/** Rank the cars: finished cars first, in the order they crossed the line, then the
 *  rest by laps completed and distance along the current lap. */
export function racePosition(cars, track) {
  const scored = cars.map((car) => ({
    car,
    score: car.finished
      ? 1000 - car.finishMs / 100000
      : (car.lap - 1) + progressOf(track, car.sample),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.car);
}
