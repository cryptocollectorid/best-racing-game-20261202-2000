// Every tuning number, colour, track and car in one place. The playfield is a fixed
// 1280x720 logical canvas; the renderer scales it to the window, so no rule below
// depends on the screen size. Speeds are world pixels per second; the HUD shows
// kilometres per hour at 0.32 km/h per px/s, so the fastest car reads about 200 km/h.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** A race is this many laps, for the player and for every rival. */
export const RACE_LAPS = 3;

/** How many cars line up on the grid, player included. */
export const GRID_SIZE = 4;

/** Half the road's width, in world pixels; the car may run this far from the centreline. */
export const ROAD_HALF = 52;

/** How far off the centreline a car counts as off the road (grass, sand or gravel). */
export const OFFROAD_DIST = 58;

/** Progress fractions (of one lap) where a boost pad sits across the road. */
export const BOOST_SPOTS = [0.16, 0.48, 0.8];

/** Seconds a boost pad's push lasts. */
export const BOOST_SECONDS = 1.15;

/** Where the best lap is kept between visits (this browser only). */
export const BEST_KEY = 'sunset-coast-gp.best-lap-ms';

export const PALETTE = {
  // Sunset Coast Loop: late-afternoon grass and sand beside a blue sea.
  coast: { ground: '#7fae5a', groundAlt: '#76a653', sand: '#e8d29a', sea: '#3d7ea6', road: '#3a3f47', edge: '#f2f0e4', kerbA: '#d8443c', kerbB: '#f5f2e8' },
  // Harbour Hairpins: dusk concrete, cranes and container yards.
  harbour: { ground: '#5d6b7a', groundAlt: '#566474', sand: '#8d8578', sea: '#2e4a63', road: '#33373d', edge: '#e8e4d2', kerbA: '#e8a13c', kerbB: '#f5f2e8' },
  // Ember Ridge: volcanic rock, ash and lava glow at the edges.
  ridge: { ground: '#4a4038', groundAlt: '#453d35', sand: '#6e5a44', sea: '#c65a2e', road: '#2f2b28', edge: '#efe8d2', kerbA: '#e85a2e', kerbB: '#f5f2e8' },
  hudPanel: 'rgba(12, 16, 24, 0.72)',
  hudText: '#f4f6f8',
  hudMuted: '#aab4c0',
  hudAccent: '#ffc53d',
  boost: '#37d6ff',
};

/** The three circuits. Each is a closed loop of control points; the track builder
 *  smooths them into a centreline. Points are world pixels, y grows downwards. */
export const TRACKS = [
  {
    id: 'coast',
    name: 'Sunset Coast Loop',
    tag: 'Flowing seaside sweeps',
    palette: 'coast',
    points: [
      [300, 900], [700, 1080], [1250, 1120], [1750, 1000], [2100, 760],
      [2150, 420], [1850, 220], [1400, 300], [1150, 520], [900, 330],
      [550, 260], [280, 480],
    ],
  },
  {
    id: 'harbour',
    name: 'Harbour Hairpins',
    tag: 'Tight turns, late braking',
    palette: 'harbour',
    points: [
      [350, 700], [800, 950], [1300, 980], [1800, 900], [2150, 650],
      [2050, 350], [1600, 220], [1250, 420], [1350, 700], [950, 620],
      [700, 350], [380, 380],
    ],
  },
  {
    id: 'ridge',
    name: 'Ember Ridge',
    tag: 'Long straight, fast chicane',
    palette: 'ridge',
    points: [
      [300, 600], [900, 1050], [1600, 1100], [2150, 950], [2200, 500],
      [1750, 260], [1200, 320], [950, 620], [1400, 700], [1050, 850],
      [600, 820], [280, 880],
    ],
  },
];

/** The three cars. Top speed in px/s, acceleration in px/s^2, grip 0..1 (how fast the
 *  car's velocity snaps to its heading: low grip slides and drifts, high grip bites). */
export const CARS = [
  {
    id: 'comet',
    name: 'Comet',
    tag: 'Balanced all-rounder',
    color: '#ffcf3d',
    stripe: '#22242a',
    topSpeed: 600,
    accel: 430,
    grip: 0.86,
    turn: 3.1,
  },
  {
    id: 'falcon',
    name: 'Falcon',
    tag: 'Fastest, slides wide',
    color: '#3fa7ff',
    stripe: '#f4f6f8',
    topSpeed: 660,
    accel: 390,
    grip: 0.72,
    turn: 2.9,
  },
  {
    id: 'titan',
    name: 'Titan',
    tag: 'Grippy, slower top end',
    color: '#e85a6e',
    stripe: '#22242a',
    topSpeed: 555,
    accel: 480,
    grip: 0.96,
    turn: 3.4,
  },
];

/** The three rivals: name, colour and how quick they are (1.0 = same pace as the
 *  player's car at its own top speed). */
export const RIVALS = [
  { name: 'Mara', color: '#7ee081', skill: 1.0 },
  { name: 'Juno', color: '#c77dff', skill: 0.97 },
  { name: 'Pip', color: '#ff9f43', skill: 0.94 },
];

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
