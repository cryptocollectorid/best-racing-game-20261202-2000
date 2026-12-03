// A tiny seeded random generator (mulberry32), so a race with a fixed seed plays the
// same way every time: the screenshot scenes and the autopilot rely on it, and the
// world takes its cosmetic randomness from it too, never from Math.random.

export function createRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random number in [min, max). */
export function range(random, min, max) {
  return min + random() * (max - min);
}

/** Pick one element of an array. */
export function pick(random, items) {
  return items[Math.floor(random() * items.length)];
}
