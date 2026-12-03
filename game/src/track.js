// The circuit: a closed Catmull-Rom spline through the track's control points,
// sampled into a dense centreline. Every sample knows its position, its heading, the
// distance along the lap so far, and how sharply the road bends there, so the cars,
// the lap counter and the renderer all read the same road.

import { BOOST_SPOTS, ROAD_HALF } from './config.js';

/** Samples per control-point span; a 12-point loop becomes about 480 samples. */
const SAMPLES_PER_SPAN = 40;

/** How far, in world pixels, the kerb stripes run along a sharp corner. */
const KERB_MIN_CURVE = 0.0016;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/**
 * Build a track from its definition. Returns the samples, the lap length, the
 * bounding box, the start/finish sample, the boost pads and the scenery dots.
 */
export function buildTrack(def, random) {
  const points = def.points;
  const count = points.length;
  const samples = [];
  for (let span = 0; span < count; span += 1) {
    const p0 = points[(span - 1 + count) % count];
    const p1 = points[span];
    const p2 = points[(span + 1) % count];
    const p3 = points[(span + 2) % count];
    for (let step = 0; step < SAMPLES_PER_SPAN; step += 1) {
      const [x, y] = catmullRom(p0, p1, p2, p3, step / SAMPLES_PER_SPAN);
      samples.push({ x, y, angle: 0, dist: 0, curve: 0 });
    }
  }
  const n = samples.length;
  let length = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const s = samples[i];
    const next = samples[(i + 1) % n];
    const prev = samples[(i - 1 + n) % n];
    s.angle = Math.atan2(next.y - prev.y, next.x - prev.x);
    s.dist = length;
    length += distance([s.x, s.y], [next.x, next.y]);
    // Curvature: how much the heading turns per pixel of road.
    const turn = Math.abs(wrapAngle(samples[(i + 2) % n].angle - samples[(i - 2 + n) % n].angle));
    s.curve = turn / Math.max(1, distance([prev.x, prev.y], [samples[(i + 2) % n].x, samples[(i + 2) % n].y]));
    if (s.x < minX) minX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.x > maxX) maxX = s.x;
    if (s.y > maxY) maxY = s.y;
  }
  // Kerb stripes only where the road really bends.
  for (let i = 0; i < n; i += 1) {
    samples[i].kerb = samples[i].curve > KERB_MIN_CURVE;
  }
  const pads = BOOST_SPOTS.map((fraction) => {
    const index = Math.floor(fraction * n) % n;
    const s = samples[index];
    return { index, x: s.x, y: s.y, angle: s.angle, fraction };
  });
  // Scenery: dots of trees, rocks or containers scattered off the road, placed once
  // from the seeded random so the same seed draws the same circuit.
  const scenery = [];
  for (let i = 0; i < 90; i += 1) {
    const x = minX - 60 + random() * (maxX - minX + 120);
    const y = minY - 60 + random() * (maxY - minY + 120);
    if (distanceToCentreline(samples, x, y, 0) < ROAD_HALF + 70) continue;
    scenery.push({ x, y, r: 10 + random() * 16, kind: Math.floor(random() * 3) });
  }
  return {
    def,
    samples,
    length,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
    pads,
    scenery,
    startIndex: 0,
  };
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle <= -Math.PI) angle += Math.PI * 2;
  return angle;
}

/**
 * The index of the sample nearest (x, y), searching a window around `hint` first
 * (cars move a little per step, so the answer is almost always nearby) and falling
 * back to a full scan when the hint is stale, for example after a reset.
 */
export function nearestSample(track, x, y, hint) {
  const samples = track.samples;
  const n = samples.length;
  let best = hint % n;
  let bestDist = Infinity;
  const search = (from, to) => {
    for (let k = from; k <= to; k += 1) {
      const i = ((k % n) + n) % n;
      const s = samples[i];
      const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
  };
  search(hint - 48, hint + 48);
  // If the nearest point in the window is suspiciously far, the hint was stale.
  if (bestDist > 220 * 220) search(0, n - 1);
  return best;
}

/** Distance from (x, y) to the nearest centreline sample, starting the search at `hint`. */
export function distanceToCentreline(samples, x, y, hint) {
  const n = samples.length;
  let best = Infinity;
  const from = Math.max(0, hint - 48);
  const to = Math.min(n - 1, hint + 48);
  for (let i = from; i <= to; i += 1) {
    const d = Math.hypot(samples[i].x - x, samples[i].y - y);
    if (d < best) best = d;
  }
  if (best === Infinity || best > 220) {
    for (let i = 0; i < n; i += 1) {
      const d = Math.hypot(samples[i].x - x, samples[i].y - y);
      if (d < best) best = d;
    }
  }
  return best;
}

/** Progress along the lap, 0..1, for a sample index. */
export function progressOf(track, index) {
  return track.samples[((index % track.samples.length) + track.samples.length) % track.samples.length].dist / track.length;
}
