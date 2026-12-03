// The screenshot scenes behind ?shot=menu|start|play|finish. Each one plays the
// real rules forward from a fresh world for a fixed number of steps, steered by the
// same autopilot that drives the rivals, so the frame is what a real race looks
// like and the same seed always gives the same frame.

import { STEP } from './config.js';
import { createWorld, EVENT_FINISH, PHASE_DONE, stepWorld } from './world.js';
import { driveAutopilot } from './ai.js';
import { SCREEN_COUNTDOWN, SCREEN_PLAY, SCREEN_RESULTS, SCREEN_TITLE } from './render.js';

/** Seconds of countdown shown in the start scene (two lights lit). */
const START_COUNTDOWN = 1.0;
/** Seconds of racing the play scene runs before its frame is taken. */
const PLAY_SECONDS = 34;
/** The play scene's frame is taken mid-drift, so the car is visibly sliding. */
const FINISH_LIMIT_SECONDS = 300;

/**
 * Set `world` to the named scene (menu, start, play or finish; any other name is
 * menu) and return the screen to draw over it. The world is rebuilt for the scene
 * so a screenshot never depends on what happened before it.
 */
export function stageShot(name, trackDef, carDef, rivals, random) {
  if (name === 'start') {
    const world = createWorld(trackDef, carDef, rivals, random);
    for (let i = 0; i < START_COUNTDOWN / STEP; i += 1) {
      stepWorld(world, { throttle: 0, steer: 0 }, STEP);
    }
    return { world, screen: SCREEN_COUNTDOWN };
  }
  if (name === 'play') {
    const world = createWorld(trackDef, carDef, rivals, random);
    runRace(world, PLAY_SECONDS);
    return { world, screen: SCREEN_PLAY };
  }
  if (name === 'finish') {
    const world = createWorld(trackDef, carDef, rivals, random);
    runRace(world, FINISH_LIMIT_SECONDS, true);
    return { world, screen: SCREEN_RESULTS };
  }
  const world = createWorld(trackDef, carDef, rivals, random);
  return { world, screen: SCREEN_TITLE };
}

/** Run the race forward, the player's car steered by the autopilot. When
 *  `untilPlayerFinishes` is set, stop as soon as the player crosses the line. */
function runRace(world, seconds, untilPlayerFinishes = false) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const events = stepWorld(world, driveAutopilot(world.player, world.track, STEP), STEP);
    if (untilPlayerFinishes && events & EVENT_FINISH) {
      // Let the rivals roll on a little so the standings settle, then stop.
      for (let j = 0; j < 90; j += 1) {
        stepWorld(world, driveAutopilot(world.player, world.track, STEP), STEP);
      }
      break;
    }
    if (world.phase === PHASE_DONE) break;
  }
}
