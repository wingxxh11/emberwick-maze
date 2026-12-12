// render.js — everything the player sees: textured stone maze, lantern
// light, ember trail, wardens, HUD with big stakes typography, and the
// minimap that fills as the keeper explores. The static maze layer is
// pre-rendered once per level to an offscreen canvas; each frame blits
// the visible window and draws only the moving pieces.

import { EAST, NORTH, SOUTH, WEST, cellXY } from './maze.js';
import { cellHash } from './random.js';
import { VIEW_CELLS, exitOpen, keysHeld } from './main.js';

export const PLAY_RECT = { x: 16, y: 104, w: 976, h: 600 };
const PANEL = { x: 1008, y: 104, w: 256, h: 600 };
const FONT = 'Verdana, Geneva, sans-serif';

const COLORS = {
  bg: '#14102a',
  panel: '#1e1838',
  panelEdge: '#4a3a7a',
  floorA: '#2c3e50',
  floorB: '#243447',
  wall: '#d29a55',
  wallDark: '#2e1a08',
  wallLight: '#eec27f',
  ember: '#ffb03a',
  trail: '#ff8c2e',
  keeper: '#fff3d6',
  cloak: '#2e8f86',
  warden: '#b04df0',
  wardenDark: '#5e1f8f',
  key: '#ffd23e',
  exit: '#3ee6c4',
  danger: '#ff5470',
  text: '#f5eedd',
  muted: '#b9aed6',
};

/** Where the maze sits on screen and which cells are visible. */
export function viewTransform(game) {
  const size = game.size;
  if (game.viewMode === 'full') {
    // Whole-maze view stretches to the full canvas height so the maze
    // stays as large as the frame allows (48 cells at 13px = 624px).
    const cell = Math.floor(624 / size);
    const span = cell * size;
    return {
      cell,
      originX: PLAY_RECT.x + (PLAY_RECT.w - span) / 2,
      originY: 720 - span - 6,
      camX: 0, camY: 0, cols: size, rows: size,
    };
  }
  const cell = Math.floor(PLAY_RECT.w / VIEW_CELLS);
  const cols = VIEW_CELLS;
  const rows = Math.floor(PLAY_RECT.h / cell);
  const keeper = cellXY(size, game.keeper.cell);
  const camX = clamp(keeper.x - Math.floor(cols / 2), 0, Math.max(0, size - cols));
  const camY = clamp(keeper.y - Math.floor(rows / 2), 0, Math.max(0, size - rows));
  return {
    cell,
    originX: PLAY_RECT.x + (PLAY_RECT.w - cell * cols) / 2,
    originY: PLAY_RECT.y + (PLAY_RECT.h - cell * rows) / 2,
    camX, camY, cols, rows,
  };
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function cellCenter(view, size, index) {
  const { x, y } = cellXY(size, index);
  return {
    x: view.originX + (x - view.camX + 0.5) * view.cell,
    y: view.originY + (y - view.camY + 0.5) * view.cell,
  };
}

function lerpCell(view, size, from, to, phase) {
  const a = cellCenter(view, size, from);
  const b = cellCenter(view, size, to);
  // A banished warden teleports; never slide it across the maze.
  if (Math.abs(a.x - b.x) > view.cell * 1.5 || Math.abs(a.y - b.y) > view.cell * 1.5) return b;
  return { x: a.x + (b.x - a.x) * phase, y: a.y + (b.y - a.y) * phase };
}

// ---- static maze layer ----------------------------------------------------

let staticLayer = null;
let staticKey = '';

function buildStaticLayer(game, cell) {
  const size = game.size;
  const layer = document.createElement('canvas');
  layer.width = size * cell;
  layer.height = size * cell;
  const ctx = layer.getContext('2d');
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x * cell;
      const py = y * cell;
      ctx.fillStyle = (x + y) % 2 === 0 ? COLORS.floorA : COLORS.floorB;
      ctx.fillRect(px, py, cell, cell);
      // Stone speckle: deterministic per cell, gives the floor texture.
      const speck = cellHash(x, y, game.levelSeed);
      ctx.fillStyle = speck > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.14)';
      const sx = px + cell * (0.15 + speck * 0.6);
      const sy = py + cell * (0.15 + ((speck * 7) % 1) * 0.6);
      ctx.fillRect(sx, sy, Math.max(2, cell * 0.09), Math.max(2, cell * 0.09));
      if (speck > 0.86) {
        ctx.fillStyle = 'rgba(62,230,196,0.10)';
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, cell * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  drawWalls(ctx, game, cell);
  return layer;
}

function drawWalls(ctx, game, cell) {
  const size = game.size;
  const stroke = Math.max(4, cell * 0.17);
  const segments = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const walls = game.walls[y * size + x];
      if (walls & NORTH) segments.push([x * cell, y * cell, (x + 1) * cell, y * cell]);
      if (walls & WEST) segments.push([x * cell, y * cell, x * cell, (y + 1) * cell]);
      if (x === size - 1 && (walls & EAST)) segments.push([(x + 1) * cell, y * cell, (x + 1) * cell, (y + 1) * cell]);
      if (y === size - 1 && (walls & SOUTH)) segments.push([x * cell, (y + 1) * cell, (x + 1) * cell, (y + 1) * cell]);
    }
  }
  const pass = (width, style, offset) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of segments) {
      ctx.moveTo(x1 + offset, y1 + offset);
      ctx.lineTo(x2 + offset, y2 + offset);
    }
    ctx.stroke();
  };
  pass(stroke + 3, COLORS.wallDark, 0);
  pass(stroke, COLORS.wall, 0);
  pass(Math.max(1.5, stroke * 0.34), COLORS.wallLight, -stroke * 0.18);
  // Brick joints along the walls, only where cells are big enough to read.
  if (cell >= 24) {
    ctx.strokeStyle = 'rgba(46,26,8,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of segments) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      if (x1 === x2) { ctx.moveTo(mx - stroke / 2, my); ctx.lineTo(mx + stroke / 2, my); }
      else { ctx.moveTo(mx, my - stroke / 2); ctx.lineTo(mx, my + stroke / 2); }
    }
    ctx.stroke();
  }
}

// ---- pieces ----------------------------------------------------------------

function drawTrail(ctx, game, view) {
  if (game.trail.length < 2) return;
  ctx.strokeStyle = COLORS.trail;
  ctx.lineWidth = Math.max(3, view.cell * 0.14);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  let pen = false;
  for (const cell of game.trail) {
    const { x, y } = cellXY(game.size, cell);
    const inView =
      x >= view.camX && x < view.camX + view.cols &&
      y >= view.camY && y < view.camY + view.rows;
    if (!inView) { pen = false; continue; } // break at viewport exits
    const point = cellCenter(view, game.size, cell);
    if (!pen) { ctx.moveTo(point.x, point.y); pen = true; }
    else ctx.lineTo(point.x, point.y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawShard(ctx, x, y, cell, now) {
  const r = Math.max(4, cell * 0.17) * (1 + Math.sin(now / 300 + x) * 0.12);
  ctx.fillStyle = '#57d7ff';
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.7, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.7, y);
  ctx.closePath();
  ctx.fill();
}

function drawKey(ctx, x, y, cell, now) {
  const s = Math.max(18, cell * 0.78);
  const bob = Math.sin(now / 260 + x * 0.05) * 2;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.shadowColor = COLORS.key;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = COLORS.key;
  ctx.lineWidth = Math.max(4, s * 0.16);
  ctx.beginPath();
  ctx.arc(-s * 0.22, 0, s * 0.26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s * 0.48, 0);
  ctx.moveTo(s * 0.34, 0);
  ctx.lineTo(s * 0.34, s * 0.24);
  ctx.moveTo(s * 0.48, 0);
  ctx.lineTo(s * 0.48, s * 0.3);
  ctx.stroke();
  ctx.restore();
}

function drawExitGate(ctx, game, view, now) {
  const { x, y } = cellXY(game.size, game.exit);
  if (x < view.camX || x >= view.camX + view.cols || y < view.camY || y >= view.camY + view.rows) return;
  const center = cellCenter(view, game.size, game.exit);
  const open = exitOpen(game);
  const w = Math.max(30, view.cell * 1.15);
  const h = Math.max(38, view.cell * 1.5);
  ctx.save();
  ctx.translate(center.x, center.y);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 1.5);
  glow.addColorStop(0, open ? 'rgba(62,230,196,0.55)' : 'rgba(255,84,112,0.35)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-w * 1.5, -w * 1.5, w * 3, w * 3);
  ctx.fillStyle = open ? '#0d4f42' : '#4f0d24';
  ctx.strokeStyle = open ? COLORS.exit : COLORS.danger;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-w / 2, h / 2);
  ctx.lineTo(-w / 2, -h / 6);
  ctx.quadraticCurveTo(0, -h / 2 - 8, w / 2, -h / 6);
  ctx.lineTo(w / 2, h / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (open) {
    ctx.fillStyle = 'rgba(190,255,240,0.85)';
    const shimmer = 0.6 + Math.sin(now / 200) * 0.25;
    ctx.globalAlpha = shimmer;
    ctx.beginPath();
    ctx.ellipse(0, 2, w * 0.26, h * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else {
    // Chains across a locked gate.
    ctx.strokeStyle = '#c9c2e8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h * 0.1);
    ctx.lineTo(w / 2, h * 0.22);
    ctx.moveTo(w / 2, -h * 0.1);
    ctx.lineTo(-w / 2, h * 0.22);
    ctx.stroke();
  }
  ctx.restore();
}

function drawKeeper(ctx, game, view, now) {
  const pos = lerpCell(view, game.size, game.keeper.previousCell, game.keeper.cell, game.tickPhase);
  const r = Math.max(game.viewMode === 'full' ? 22 : 16, view.cell * 0.48);
  ctx.save();
  ctx.translate(pos.x, pos.y);
  // Lantern light pool.
  const light = ctx.createRadialGradient(0, 0, 2, 0, 0, view.cell * 3.4);
  light.addColorStop(0, 'rgba(255,196,86,0.34)');
  light.addColorStop(1, 'rgba(255,196,86,0)');
  ctx.fillStyle = light;
  ctx.fillRect(-view.cell * 3.4, -view.cell * 3.4, view.cell * 6.8, view.cell * 6.8);
  // A pale halo ring keeps the keeper findable at any zoom.
  ctx.strokeStyle = 'rgba(255,248,230,0.9)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
  ctx.stroke();
  if (game.invulnerable > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 11 + Math.sin(now / 90) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Cloak, hood and face.
  ctx.fillStyle = COLORS.cloak;
  ctx.strokeStyle = '#0c2b28';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.95, -r * 0.25, r * 0.8, r);
  ctx.quadraticCurveTo(0, r * 1.18, -r * 0.8, r);
  ctx.quadraticCurveTo(-r * 0.95, -r * 0.25, 0, -r);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.keeper;
  ctx.beginPath();
  ctx.arc(0, -r * 0.38, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#26203d';
  ctx.beginPath();
  ctx.arc(-r * 0.15, -r * 0.4, r * 0.07, 0, Math.PI * 2);
  ctx.arc(r * 0.15, -r * 0.4, r * 0.07, 0, Math.PI * 2);
  ctx.fill();
  // The lantern itself, held out front with a white-hot core.
  const sway = Math.sin(now / 240) * r * 0.08;
  ctx.strokeStyle = '#5a3a14';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(r * 0.45, r * 0.1);
  ctx.lineTo(r * 0.95, r * 0.32 + sway);
  ctx.stroke();
  ctx.fillStyle = COLORS.ember;
  ctx.shadowColor = COLORS.ember;
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(r * 1.02, r * 0.42 + sway, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff8e6';
  ctx.beginPath();
  ctx.arc(r * 1.02, r * 0.42 + sway, r * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return pos;
}

function drawWarden(ctx, game, view, warden, now) {
  const { x, y } = cellXY(game.size, warden.cell);
  if (x < view.camX - 1 || x >= view.camX + view.cols + 1 || y < view.camY - 1 || y >= view.camY + view.rows + 1) return;
  const pos = lerpCell(view, game.size, warden.previousCell, warden.cell, game.tickPhase);
  const r = Math.max(game.viewMode === 'full' ? 22 : 16, view.cell * 0.49);
  ctx.save();
  ctx.translate(pos.x, pos.y + Math.sin(now / 300 + warden.spawn) * 2);
  // A violet halo ring keeps the threat findable at any zoom.
  ctx.strokeStyle = 'rgba(216,140,255,0.9)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
  ctx.stroke();
  if (warden.hunting) {
    ctx.strokeStyle = 'rgba(255,84,112,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 7 + Math.sin(now / 120) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Spectral body with a tattered hem.
  const body = ctx.createLinearGradient(0, -r, 0, r);
  body.addColorStop(0, COLORS.warden);
  body.addColorStop(1, COLORS.wardenDark);
  ctx.fillStyle = body;
  ctx.strokeStyle = '#2a0a45';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r, -r * 0.7, r * 0.85, r * 0.55);
  for (let i = 0; i < 4; i++) {
    const hx = r * 0.85 - (i + 0.5) * (r * 1.7 / 4);
    ctx.lineTo(hx, r * (i % 2 === 0 ? 1.0 : 0.62));
  }
  ctx.quadraticCurveTo(-r, -r * 0.7, 0, -r);
  ctx.fill();
  ctx.stroke();
  // Horns and burning eyes.
  ctx.strokeStyle = '#e8ddff';
  ctx.lineWidth = Math.max(3, r * 0.14);
  ctx.beginPath();
  ctx.moveTo(-r * 0.55, -r * 0.78);
  ctx.quadraticCurveTo(-r * 1.05, -r * 1.15, -r * 0.8, -r * 1.35);
  ctx.moveTo(r * 0.55, -r * 0.78);
  ctx.quadraticCurveTo(r * 1.05, -r * 1.15, r * 0.8, -r * 1.35);
  ctx.stroke();
  ctx.fillStyle = warden.stunned > 0 ? '#ffe27a' : '#ff5470';
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(-r * 0.32, -r * 0.3, r * 0.13, 0, Math.PI * 2);
  ctx.arc(r * 0.32, -r * 0.3, r * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  if (warden.stunned > 0) {
    ctx.fillStyle = '#ffe27a';
    ctx.font = `bold ${Math.max(20, r)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('✦ ✦', 0, -r * 1.45);
  }
  ctx.restore();
}

function drawHeart(ctx, x, y, s, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 30, s / 30);
  ctx.fillStyle = filled ? COLORS.danger : 'rgba(255,84,112,0.18)';
  ctx.strokeStyle = filled ? '#8f1f38' : 'rgba(255,84,112,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 12);
  ctx.bezierCurveTo(-18, -2, -12, -16, 0, -7);
  ctx.bezierCurveTo(12, -16, 18, -2, 0, 12);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function formatTime(ms) {
  const total = Math.floor(ms / 1000);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function drawHud(ctx, game) {
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(0, 0, 1280, 92);
  ctx.fillStyle = COLORS.panelEdge;
  ctx.fillRect(0, 92, 1280, 4);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.ember;
  ctx.font = `bold 34px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('EMBERWICK', 24, 47);
  ctx.fillStyle = COLORS.text;
  ctx.font = `bold 38px ${FONT}`;
  ctx.fillText(`LEVEL ${game.level}`, 300, 47);
  // Keys held, with key glyphs beside the count.
  const held = keysHeld(game);
  ctx.fillStyle = held === game.keys.length ? COLORS.exit : COLORS.key;
  ctx.fillText(`${held}/${game.keys.length} KEYS`, 520, 47);
  for (let i = 0; i < game.keys.length; i++) {
    ctx.globalAlpha = i < held ? 1 : 0.25;
    drawKey(ctx, 770 + i * 44, 47, 30, 0);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'right';
  ctx.fillText(formatTime(game.timeMs), 1050, 47);
  ctx.fillStyle = COLORS.muted;
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillText(`${game.steps} STEPS`, 1256, 47);
  ctx.textAlign = 'left';
}

function drawMinimap(ctx, game, view) {
  const mapSize = 224;
  const mx = PANEL.x + (PANEL.w - mapSize) / 2;
  const my = PANEL.y + 52;
  ctx.fillStyle = COLORS.text;
  ctx.font = `bold 30px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('MAP', mx, PANEL.y + 24);
  ctx.fillStyle = '#0d0a1e';
  ctx.fillRect(mx - 4, my - 4, mapSize + 8, mapSize + 8);
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 3;
  ctx.strokeRect(mx - 4, my - 4, mapSize + 8, mapSize + 8);
  const scale = mapSize / game.size;
  for (let y = 0; y < game.size; y++) {
    for (let x = 0; x < game.size; x++) {
      if (!game.explored[y * game.size + x]) continue;
      ctx.fillStyle = (x + y) % 2 === 0 ? '#47617d' : '#3c546e';
      ctx.fillRect(mx + x * scale, my + y * scale, Math.ceil(scale), Math.ceil(scale));
    }
  }
  const dot = (cell, color, r) => {
    const { x, y } = cellXY(game.size, cell);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(mx + (x + 0.5) * scale, my + (y + 0.5) * scale, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const cell of game.trail) dot(cell, 'rgba(255,140,46,0.55)', Math.max(1.6, scale * 0.32));
  for (const key of game.keys) if (!key.taken) dot(key.cell, COLORS.key, 4.5);
  dot(game.exit, exitOpen(game) ? COLORS.exit : COLORS.danger, 5.5);
  for (const warden of game.wardens) dot(warden.cell, COLORS.warden, 4.5);
  dot(game.keeper.cell, '#ffffff', 5);
  // Viewport box: what the big view is showing right now.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(
    mx + view.camX * scale, my + view.camY * scale,
    view.cols * scale, view.rows * scale,
  );
  return my + mapSize;
}

function drawPanel(ctx, game, view) {
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h);
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 3;
  ctx.strokeRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h);
  let y = drawMinimap(ctx, game, view) + 38;
  const x = PANEL.x + 18;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  // Exit state: the stakes line, big and short.
  const open = exitOpen(game);
  ctx.fillStyle = open ? COLORS.exit : COLORS.danger;
  ctx.font = `bold 34px ${FONT}`;
  ctx.fillText(open ? 'EXIT OPEN' : 'EXIT LOCKED', x, y);
  y += 46;
  for (let i = 0; i < game.config.hearts; i++) {
    drawHeart(ctx, x + 22 + i * 52, y, 42, i < game.hearts);
  }
  ctx.fillStyle = COLORS.text;
  ctx.font = `bold 36px ${FONT}`;
  ctx.fillText(`${game.hearts}`, x + 22 + game.config.hearts * 52, y);
  y += 46;
  ctx.fillStyle = COLORS.ember;
  ctx.font = `bold 32px ${FONT}`;
  ctx.fillText(`FLARE ×${game.flares}`, x, y);
  y += 46;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(`SCORE ${game.score}`, x, y);
  y += 52;
  ctx.fillStyle = COLORS.muted;
  ctx.font = `bold 28px ${FONT}`;
  ctx.fillText('WASD MOVE', x, y);
  y += 37;
  ctx.fillText('SPACE FLARE', x, y);
  y += 37;
  ctx.fillText('CLICK WALK', x, y);
}

function drawBanner(ctx, game, now) {
  if (!game.banner || now > game.banner.until) return;
  const cx = PLAY_RECT.x + PLAY_RECT.w / 2;
  const cy = PLAY_RECT.y + PLAY_RECT.h - 92;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 58px ${FONT}`;
  const width = Math.max(ctx.measureText(game.banner.text).width, 340) + 70;
  ctx.fillStyle = 'rgba(16,12,34,0.82)';
  ctx.strokeStyle = COLORS.ember;
  ctx.lineWidth = 3;
  const height = game.banner.sub ? 118 : 88;
  ctx.beginPath();
  ctx.roundRect(cx - width / 2, cy - height / 2, width, height, 16);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.text;
  ctx.fillText(game.banner.text, cx, cy - (game.banner.sub ? 24 : 0));
  if (game.banner.sub) {
    ctx.fillStyle = COLORS.ember;
    ctx.font = `bold 30px ${FONT}`;
    ctx.fillText(game.banner.sub, cx, cy + 30);
  }
  if (game.mode === 'clear' || game.mode === 'won') {
    ctx.font = 'bold 54px Verdana, Geneva, sans-serif';
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < (game.stars || 1) ? COLORS.key : 'rgba(255,210,62,0.22)';
      ctx.fillText('★', cx + (i - 1) * 74, cy - height / 2 - 42);
    }
  }
  ctx.restore();
}

/** Torch pillars filling the margins beside a whole-maze view. */
function drawSideTorches(ctx, view, now) {
  const span = view.cell * view.cols;
  const leftGap = view.originX - PLAY_RECT.x;
  if (leftGap < 70) return;
  const columns = [
    PLAY_RECT.x + leftGap / 2,
    view.originX + span + leftGap / 2,
  ];
  for (const cx of columns) {
    for (let i = 0; i < 3; i++) {
      const cy = PLAY_RECT.y + 110 + i * 190;
      ctx.fillStyle = '#2a2148';
      ctx.strokeStyle = COLORS.panelEdge;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(cx - 26, cy - 70, 52, 140, 10);
      ctx.fill();
      ctx.stroke();
      const flicker = Math.sin(now / 160 + i * 2 + cx) * 3;
      const flame = ctx.createRadialGradient(cx, cy - 34, 2, cx, cy - 34, 44);
      flame.addColorStop(0, 'rgba(255,214,110,0.95)');
      flame.addColorStop(0.45, 'rgba(255,140,46,0.55)');
      flame.addColorStop(1, 'rgba(255,140,46,0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 34 + flicker * 0.3, 30, 44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5a3a14';
      ctx.fillRect(cx - 4, cy - 18, 8, 34);
    }
  }
}

/** Draw one frame of the whole game. */
export function drawGame(canvas, game, now) {
  const ctx = canvas.getContext('2d');
  const view = viewTransform(game);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, 1280, 720);
  ctx.save();
  if (game.shake > 0) {
    ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
    game.shake = Math.max(0, game.shake - 1.2);
  }
  // Maze window with a framed edge.
  ctx.fillStyle = '#0d0a1e';
  ctx.fillRect(PLAY_RECT.x - 4, PLAY_RECT.y - 4, PLAY_RECT.w + 8, PLAY_RECT.h + 8);
  const key = `${game.levelSeed}:${game.viewMode}:${view.cell}`;
  if (key !== staticKey) {
    staticLayer = buildStaticLayer(game, view.cell);
    staticKey = key;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(PLAY_RECT.x, PLAY_RECT.y, PLAY_RECT.w, PLAY_RECT.h);
  ctx.clip();
  if (game.viewMode === 'full') drawSideTorches(ctx, view, now);
  ctx.drawImage(
    staticLayer,
    view.camX * view.cell, view.camY * view.cell,
    view.cols * view.cell, view.rows * view.cell,
    view.originX, view.originY,
    view.cols * view.cell, view.rows * view.cell,
  );
  drawTrail(ctx, game, view);
  for (const cell of game.shards) {
    const { x, y } = cellXY(game.size, cell);
    if (x < view.camX || x >= view.camX + view.cols || y < view.camY || y >= view.camY + view.rows) continue;
    const point = cellCenter(view, game.size, cell);
    drawShard(ctx, point.x, point.y, view.cell, now);
  }
  drawExitGate(ctx, game, view, now);
  for (const keyItem of game.keys) {
    if (keyItem.taken) continue;
    const { x, y } = cellXY(game.size, keyItem.cell);
    if (x < view.camX || x >= view.camX + view.cols || y < view.camY || y >= view.camY + view.rows) continue;
    const point = cellCenter(view, game.size, keyItem.cell);
    drawKey(ctx, point.x, point.y, view.cell, now);
  }
  for (const warden of game.wardens) drawWarden(ctx, game, view, warden, now);
  const keeperPos = drawKeeper(ctx, game, view, now);
  if (now < game.flareFxUntil) {
    const progress = Math.min(1, Math.max(0, 1 - (game.flareFxUntil - now) / 450));
    ctx.strokeStyle = `rgba(255,210,62,${0.9 - progress * 0.7})`;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(keeperPos.x, keeperPos.y, progress * view.cell * 6.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Lantern vignette: the dark presses in at the edges of the view.
  if (game.viewMode === 'viewport') {
    const vignette = ctx.createRadialGradient(
      keeperPos.x, keeperPos.y, view.cell * 5,
      keeperPos.x, keeperPos.y, view.cell * 13,
    );
    vignette.addColorStop(0, 'rgba(8,6,20,0)');
    vignette.addColorStop(1, 'rgba(8,6,20,0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(PLAY_RECT.x, PLAY_RECT.y, PLAY_RECT.w, PLAY_RECT.h);
  }
  ctx.restore();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 3;
  ctx.strokeRect(PLAY_RECT.x - 4, PLAY_RECT.y - 4, PLAY_RECT.w + 8, PLAY_RECT.h + 8);
  ctx.restore();
  drawHud(ctx, game);
  drawPanel(ctx, game, view);
  drawBanner(ctx, game, now);
}
