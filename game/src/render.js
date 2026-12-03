// Everything the eye sees, drawn on one canvas in a fixed 1280x720 logical space.
// The camera follows the player's car; the HUD, the minimap and the menus are drawn
// in screen space on top. No images, no fonts to load: every shape is drawn.

import { FIELD, GRID_SIZE, PALETTE, RACE_LAPS, ROAD_HALF, TRACKS, CARS } from './config.js';
import { kmh } from './car.js';
import { formatMs, GREEN_AT, LIGHT_TIMES, playerBestLap, playerPosition } from './world.js';
import { racePosition } from './ai.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_RESULTS = 'results';

/** Camera zoom: world pixels per screen pixel. */
const ZOOM = 0.72;

/** The menu's click targets, in logical pixels; main.js uses the same numbers. */
export const MENU = {
  trackCards: TRACKS.map((_, i) => ({ x: 90 + i * 390, y: 300, w: 360, h: 150 })),
  carCards: CARS.map((_, i) => ({ x: 90 + i * 390, y: 480, w: 360, h: 110 })),
  start: { x: 490, y: 620, w: 300, h: 56 },
};

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let dpr = 1;

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(FIELD.width * dpr);
    canvas.height = Math.round(FIELD.height * dpr);
  }
  resize();
  window.addEventListener('resize', resize);

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = PALETTE.hudPanel;
    roundRect(x, y, w, h, 10);
    ctx.fill();
  }

  function text(str, x, y, size, color, align = 'left', weight = 600) {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(str, x, y);
  }

  function drawGround(world) {
    const pal = PALETTE[world.track.def.palette];
    const player = world.player;
    // The ground under the camera: a big rect around the player, so the whole
    // screen is grass (or concrete, or ash) no matter where the car is.
    ctx.fillStyle = pal.ground;
    ctx.fillRect(player.x - 1600, player.y - 1200, 3200, 2400);
    // Soft patches of the alternate ground tone, scattered over the whole map.
    ctx.fillStyle = pal.groundAlt;
    const b = world.track.bounds;
    for (let i = 0; i < 26; i += 1) {
      const px = b.minX - 100 + ((i * 7919) % 1000) / 1000 * (b.width + 200);
      const py = b.minY - 100 + ((i * 104729) % 1000) / 1000 * (b.height + 200);
      ctx.beginPath();
      ctx.ellipse(px, py, 90 + (i % 5) * 40, 60 + (i % 3) * 30, (i % 7) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // Scenery: trees, rocks and containers, off the road.
    for (const dot of world.track.scenery) {
      ctx.fillStyle = dot.kind === 0 ? '#3f7a3a' : dot.kind === 1 ? '#8a8f96' : '#b5762e';
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
      ctx.fill();
      if (dot.kind === 0) {
        ctx.fillStyle = '#57a047';
        ctx.beginPath();
        ctx.arc(dot.x - dot.r * 0.25, dot.y - dot.r * 0.25, dot.r * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawRoad(world) {
    const pal = PALETTE[world.track.def.palette];
    const samples = world.track.samples;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(samples[0].x, samples[0].y);
      for (let i = 1; i < samples.length; i += 1) ctx.lineTo(samples[i].x, samples[i].y);
      ctx.closePath();
    };
    // Edge lines, then the asphalt, then a dashed centre line.
    ctx.strokeStyle = pal.edge;
    path();
    ctx.lineWidth = ROAD_HALF * 2 + 12;
    ctx.stroke();
    ctx.strokeStyle = pal.road;
    path();
    ctx.lineWidth = ROAD_HALF * 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240, 238, 225, 0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([20, 30]);
    path();
    ctx.stroke();
    ctx.setLineDash([]);
    // Red-and-white kerbs where the road bends hard.
    for (let i = 0; i < samples.length; i += 4) {
      const s = samples[i];
      if (!s.kerb) continue;
      const nx = Math.cos(s.angle + Math.PI / 2);
      const ny = Math.sin(s.angle + Math.PI / 2);
      ctx.strokeStyle = Math.floor(i / 4) % 2 === 0 ? pal.kerbA : pal.kerbB;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(s.x + nx * (ROAD_HALF + 2), s.y + ny * (ROAD_HALF + 2));
      ctx.lineTo(s.x + nx * (ROAD_HALF + 9), s.y + ny * (ROAD_HALF + 9));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.x - nx * (ROAD_HALF + 2), s.y - ny * (ROAD_HALF + 2));
      ctx.lineTo(s.x - nx * (ROAD_HALF + 9), s.y - ny * (ROAD_HALF + 9));
      ctx.stroke();
    }
    drawStartLine(world);
    drawBoostPads(world);
  }

  function drawStartLine(world) {
    const s = world.track.samples[world.track.startIndex];
    const fx = Math.cos(s.angle);
    const fy = Math.sin(s.angle);
    const nx = Math.cos(s.angle + Math.PI / 2);
    const ny = Math.sin(s.angle + Math.PI / 2);
    const cols = 8;
    const rows = 2;
    const cell = (ROAD_HALF * 2) / cols;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111214' : '#f5f2e8';
        const along = -8 + r * 8;
        const across = -ROAD_HALF + c * cell;
        const cx = s.x + fx * along + nx * across;
        const cy = s.y + fy * along + ny * across;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s.angle);
        ctx.fillRect(0, 0, 8, cell);
        ctx.restore();
      }
    }
    // The gantry posts above the line.
    ctx.fillStyle = '#22242a';
    ctx.fillRect(s.x + nx * (ROAD_HALF + 6) - 4, s.y + ny * (ROAD_HALF + 6) - 4, 8, 8);
    ctx.fillRect(s.x - nx * (ROAD_HALF + 6) - 4, s.y - ny * (ROAD_HALF + 6) - 4, 8, 8);
  }

  function drawBoostPads(world) {
    for (const pad of world.track.pads) {
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.rotate(pad.angle);
      ctx.fillStyle = 'rgba(55, 214, 255, 0.9)';
      for (let k = -1; k <= 1; k += 1) {
        ctx.beginPath();
        ctx.moveTo(-14 + k * 14, -30);
        ctx.lineTo(2 + k * 14, 0);
        ctx.lineTo(-14 + k * 14, 30);
        ctx.lineTo(-2 + k * 14, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawSkids(world) {
    ctx.strokeStyle = 'rgba(20, 18, 16, 0.4)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const skid of world.skids) {
      ctx.globalAlpha = Math.min(1, skid.life / 2);
      ctx.beginPath();
      ctx.moveTo(skid.x, skid.y);
      ctx.lineTo(skid.x - Math.cos(skid.angle) * 14, skid.y - Math.sin(skid.angle) * 14);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawParticles(world) {
    for (const p of world.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawCar(car, isPlayer) {
    ctx.save();
    ctx.translate(car.x, car.y);
    // Soft shadow, offset down and right.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(3, 5, 24, 14, car.angle, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(car.angle);
    // Body.
    ctx.fillStyle = car.color;
    roundRect(-23, -12, 46, 24, 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Racing stripe.
    ctx.fillStyle = car.stripe;
    ctx.fillRect(-23, -4, 46, 8);
    // Windshield and rear window.
    ctx.fillStyle = '#1d2733';
    roundRect(6, -8, 10, 16, 3);
    ctx.fill();
    roundRect(-16, -8, 7, 16, 3);
    ctx.fill();
    // Boost flame, flickering with the boost timer so it never needs Math.random.
    if (car.boost > 0) {
      ctx.fillStyle = '#ff9f2e';
      const flicker = 6 + (car.boost * 97) % 8;
      ctx.beginPath();
      ctx.moveTo(-23, -8);
      ctx.lineTo(-34 - flicker, 0);
      ctx.lineTo(-23, 8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Name tag above the car; the player also gets a white ring.
    ctx.fillStyle = isPlayer ? '#ffffff' : 'rgba(244, 246, 248, 0.85)';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isPlayer ? 'YOU' : car.name, car.x, car.y - 30);
    if (isPlayer) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(car.x, car.y, 30, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawMinimap(world) {
    const b = world.track.bounds;
    const box = { x: FIELD.width - 262, y: 16, w: 246, h: 150 };
    panel(box.x, box.y, box.w, box.h);
    const scale = Math.min((box.w - 24) / b.width, (box.h - 24) / b.height);
    const ox = box.x + 12 + ((box.w - 24) - b.width * scale) / 2;
    const oy = box.y + 12 + ((box.h - 24) - b.height * scale) / 2;
    const px = (x) => ox + (x - b.minX) * scale;
    const py = (y) => oy + (y - b.minY) * scale;
    ctx.strokeStyle = '#e8e6da';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    world.track.samples.forEach((s, i) => {
      if (i === 0) ctx.moveTo(px(s.x), py(s.y));
      else ctx.lineTo(px(s.x), py(s.y));
    });
    ctx.closePath();
    ctx.stroke();
    // Start line tick.
    const s0 = world.track.samples[0];
    ctx.strokeStyle = '#ffc53d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px(s0.x) - 6, py(s0.y));
    ctx.lineTo(px(s0.x) + 6, py(s0.y));
    ctx.stroke();
    for (const car of world.cars) {
      ctx.fillStyle = car.isPlayer ? '#ffffff' : car.color;
      ctx.beginPath();
      ctx.arc(px(car.x), py(car.y), car.isPlayer ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#22242a';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  function drawHud(world, screen) {
    const player = world.player;
    // Top-left race panel: lap, position, time, best lap.
    panel(16, 16, 250, 118);
    text(`LAP ${Math.min(player.lap, RACE_LAPS)}/${RACE_LAPS}`, 32, 52, 26, PALETTE.hudText, 'left', 800);
    const pos = playerPosition(world);
    const suffix = pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th';
    text(`${pos}${suffix} / ${GRID_SIZE}`, 32, 88, 26, pos === 1 ? PALETTE.hudAccent : PALETTE.hudText, 'left', 800);
    text(`TIME ${formatMs(world.raceMs)}`, 32, 114, 16, PALETTE.hudMuted);
    const best = playerBestLap(world);
    text(`BEST ${best === null ? '--:--.---' : formatMs(best)}`, 150, 114, 16, PALETTE.hudMuted);
    drawMinimap(world);
    // Speed, bottom right, big enough to read at a glance.
    panel(FIELD.width - 226, FIELD.height - 104, 210, 88);
    text(`${kmh(player)}`, FIELD.width - 36, FIELD.height - 44, 44, PALETTE.hudText, 'right', 800);
    text('km/h', FIELD.width - 36, FIELD.height - 24, 14, PALETTE.hudMuted, 'right');
    text(player.boost > 0 ? 'BOOST!' : player.offroad ? 'OFF ROAD' : 'SPEED', FIELD.width - 200, FIELD.height - 44, 15, player.boost > 0 ? PALETTE.boost : PALETTE.hudMuted, 'left', 800);
    if (player.boost > 0) {
      ctx.fillStyle = PALETTE.boost;
      ctx.fillRect(FIELD.width - 200, FIELD.height - 34, 150 * (player.boost / 1.15), 6);
    }
    // Lap flash and wrong-way warnings, centre screen.
    if (world.lapFlash && world.time < world.lapFlash.until) {
      text(world.lapFlash.text, FIELD.width / 2, 190, 30, PALETTE.hudAccent, 'center', 800);
    }
    if (player.wrongWay && screen === SCREEN_PLAY) {
      text('WRONG WAY!', FIELD.width / 2, 240, 34, '#ff5a4e', 'center', 800);
    }
  }

  function drawCountdown(world) {
    const lit = LIGHT_TIMES.filter((t) => world.countdown >= t).length;
    const green = world.countdown >= GREEN_AT;
    const cx = FIELD.width / 2;
    const cy = 300;
    panel(cx - 150, cy - 46, 300, 92);
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = i < lit ? (green ? '#39d353' : '#ff3b30') : '#3a3f47';
      ctx.beginPath();
      ctx.arc(cx - 80 + i * 80, cy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    text(green ? 'GO!' : 'GET READY', cx, cy + 84, 34, green ? '#39d353' : PALETTE.hudText, 'center', 800);
  }

  function drawTitle(world, trackIndex, carIndex, bestLapMs) {
    ctx.fillStyle = '#10141c';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // A strip of the selected track, drawn small as a preview.
    const track = world.track;
    const b = track.bounds;
    const scale = Math.min(1080 / b.width, 190 / b.height);
    const ox = (FIELD.width - b.width * scale) / 2;
    const oy = 96 + (190 - b.height * scale) / 2;
    ctx.strokeStyle = PALETTE[track.def.palette].road;
    ctx.lineWidth = 16;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.samples.forEach((s, i) => {
      const x = ox + (s.x - b.minX) * scale;
      const y = oy + (s.y - b.minY) * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = PALETTE[track.def.palette].edge;
    ctx.lineWidth = 2;
    ctx.stroke();
    text('SUNSET COAST GRAND PRIX', FIELD.width / 2, 62, 44, '#ffc53d', 'center', 800);
    text('Three laps. Three rivals. One sunset to chase.', FIELD.width / 2, 96, 18, PALETTE.hudMuted, 'center');
    text('1 · PICK A TRACK', 90, 288, 18, PALETTE.hudText, 'left', 800);
    TRACKS.forEach((t, i) => {
      const r = MENU.trackCards[i];
      const selected = i === trackIndex;
      ctx.fillStyle = selected ? '#2b3442' : '#1b212c';
      roundRect(r.x, r.y, r.w, r.h, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffc53d' : '#333d4c';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      text(t.name, r.x + 20, r.y + 40, 22, PALETTE.hudText, 'left', 800);
      text(t.tag, r.x + 20, r.y + 72, 15, PALETTE.hudMuted);
      text(selected ? 'SELECTED' : 'CLICK TO PICK', r.x + 20, r.y + 116, 13, selected ? '#ffc53d' : PALETTE.hudMuted, 'left', 800);
    });
    text('2 · PICK A CAR', 90, 468, 18, PALETTE.hudText, 'left', 800);
    CARS.forEach((c, i) => {
      const r = MENU.carCards[i];
      const selected = i === carIndex;
      ctx.fillStyle = selected ? '#2b3442' : '#1b212c';
      roundRect(r.x, r.y, r.w, r.h, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffc53d' : '#333d4c';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      // A little side view of the car.
      ctx.save();
      ctx.translate(r.x + 52, r.y + 55);
      ctx.fillStyle = c.color;
      roundRect(-34, -14, 68, 28, 9);
      ctx.fill();
      ctx.fillStyle = c.stripe;
      ctx.fillRect(-34, -5, 68, 10);
      ctx.fillStyle = '#1d2733';
      roundRect(8, -9, 13, 18, 4);
      ctx.fill();
      ctx.restore();
      text(c.name, r.x + 108, r.y + 42, 21, PALETTE.hudText, 'left', 800);
      text(c.tag, r.x + 108, r.y + 68, 14, PALETTE.hudMuted);
      text(`Top ${Math.round(c.topSpeed * 0.32)} km/h`, r.x + 108, r.y + 92, 13, PALETTE.hudMuted);
    });
    const start = MENU.start;
    ctx.fillStyle = '#ffc53d';
    roundRect(start.x, start.y, start.w, start.h, 12);
    ctx.fill();
    text('START RACE', start.x + start.w / 2, start.y + 37, 24, '#22242a', 'center', 800);
    text('Arrows / WASD to drive · Down to brake and reverse · P pause · M mute', FIELD.width / 2, 700, 14, PALETTE.hudMuted, 'center');
    if (bestLapMs !== null) {
      text(`Your best lap here: ${formatMs(bestLapMs)}`, FIELD.width / 2, 130, 15, PALETTE.hudAccent, 'center');
    }
  }

  function drawResults(world) {
    ctx.fillStyle = 'rgba(10, 13, 19, 0.82)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    const standings = racePosition(world.cars, world.track);
    const pos = standings.indexOf(world.player) + 1;
    panel(FIELD.width / 2 - 320, 90, 640, 520);
    text(pos === 1 ? 'YOU WIN!' : `FINISHED ${pos}${pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'}`, FIELD.width / 2, 150, 40, pos === 1 ? '#ffc53d' : PALETTE.hudText, 'center', 800);
    text(`${world.track.def.name} · ${RACE_LAPS} laps · ${formatMs(world.player.finishMs || world.raceMs)}`, FIELD.width / 2, 186, 17, PALETTE.hudMuted, 'center');
    standings.forEach((car, i) => {
      const y = 236 + i * 56;
      const medal = i === 0 ? '#ffc53d' : i === 1 ? '#cfd6de' : i === 2 ? '#e09a5a' : PALETTE.hudMuted;
      text(`${i + 1}`, FIELD.width / 2 - 270, y, 24, medal, 'left', 800);
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(FIELD.width / 2 - 220, y - 8, 11, 0, Math.PI * 2);
      ctx.fill();
      text(car.isPlayer ? 'YOU' : car.name, FIELD.width / 2 - 196, y, 22, car.isPlayer ? '#ffffff' : PALETTE.hudText, 'left', 800);
      const lapText = car.lapTimes.length > 0 ? `best ${formatMs(Math.min(...car.lapTimes))}` : '';
      text(car.finished ? formatMs(car.finishMs) : 'DNF', FIELD.width / 2 + 40, y, 18, PALETTE.hudText, 'left');
      text(lapText, FIELD.width / 2 + 290, y, 15, PALETTE.hudMuted, 'right');
    });
    text('Press Enter or click to race again', FIELD.width / 2, 560, 18, PALETTE.hudText, 'center');
    text('Press T for the track menu', FIELD.width / 2, 588, 15, PALETTE.hudMuted, 'center');
  }

  /** Paint one frame. `view` carries the screen and the menu selection. */
  function draw(view) {
    const { world, screen, trackIndex, carIndex, bestLapMs } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (screen === SCREEN_TITLE) {
      drawTitle(world, trackIndex, carIndex, bestLapMs);
      return;
    }
    // Camera: follow the player, zoomed out enough to read the road ahead. The
    // screen is filled with the ground colour first, so no corner stays black.
    const player = world.player;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PALETTE[world.track.def.palette].ground;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.translate(FIELD.width / 2, FIELD.height / 2);
    ctx.scale(ZOOM, ZOOM);
    ctx.translate(-player.x, -player.y);
    drawGround(world);
    drawRoad(world);
    drawSkids(world);
    drawParticles(world);
    for (const car of world.cars) drawCar(car, car === player);
    // A lost driver gets a guide: when the player is off the road, a yellow
    // arrow over the car points back to the nearest piece of tarmac.
    if (player.offroad) {
      const target = world.track.samples[player.sample];
      const guideAngle = Math.atan2(target.y - player.y, target.x - player.x);
      const pulse = 0.65 + 0.35 * Math.sin(world.time * 6);
      ctx.save();
      ctx.translate(player.x + Math.cos(guideAngle) * 62, player.y + Math.sin(guideAngle) * 62);
      ctx.rotate(guideAngle);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#ffc53d';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -10);
      ctx.lineTo(-8, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHud(world, screen);
    if (screen === SCREEN_COUNTDOWN) drawCountdown(world);
    if (screen === SCREEN_PAUSED) {
      ctx.fillStyle = 'rgba(10, 13, 19, 0.7)';
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
      text('PAUSED', FIELD.width / 2, 340, 52, PALETTE.hudText, 'center', 800);
      text('Press P or Space to keep racing', FIELD.width / 2, 384, 18, PALETTE.hudMuted, 'center');
    }
    if (screen === SCREEN_RESULTS) drawResults(world);
  }

  return { draw };
}
