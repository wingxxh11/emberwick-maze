// main.js — Emberwick: the lantern keeper, the ember keys and the wardens.
// Game state, the tick loop, tools (flare, click-to-walk) and level flow.
// Rendering lives in render.js, input in input.js, hunters in chasers.js.

import {
  braidMaze, cellIndex, cellXY, generateMaze, openNeighbours,
  pathFraction, shortestPath,
} from './maze.js';
import { keyFractions, levelConfig } from './levels.js';
import { banishWarden, createWardens, flareStun, tickWardens } from './chasers.js';
import {
  isMuted, playCatch, playFlare, playGameOver, playGateOpen, playKey,
  playLevelClear, playShard, playStep, setMuted,
} from './audio.js';
import { drawGame } from './render.js';
import { attachInput } from './input.js';
import { applyShotScene } from './shots.js';

export const TICK_MS = 150;
export const VIEW_CELLS = 24;
const INVULNERABLE_TICKS = 15;
const FLARE_RADIUS = 6;
const FLARE_STUN_TICKS = 20;

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
const params = new URLSearchParams(location.search);

/** A fresh run: level 1, full hearts, no score yet. */
export function createGame(seed) {
  const game = {
    seed,
    level: 1,
    score: 0,
    totalShards: 0,
    mode: 'play',
    frozen: false,
    banner: null,
    shake: 0,
    flareFxUntil: 0,
    heldDirection: null,
    clickPath: [],
    tickPhase: 1,
  };
  startLevel(game, 1);
  return game;
}

/** Build one level: maze, keys on the solution, shards, wardens, keeper. */
export function startLevel(game, level) {
  const config = levelConfig(level);
  const size = config.size;
  const seed = (game.seed + level * 7919) >>> 0;
  const walls = braidMaze(generateMaze(size, seed), size, config.braid, seed);
  const start = cellIndex(size, 0, size - 1);
  const exit = cellIndex(size, size - 1, 0);
  const solution = shortestPath(walls, size, start, exit);
  const keys = keyFractions(config.keys).map((fraction) => ({
    cell: pathFraction(solution, fraction),
    taken: false,
  }));
  game.level = level;
  game.config = config;
  game.size = size;
  game.levelSeed = seed;
  game.walls = walls;
  game.start = start;
  game.exit = exit;
  game.solution = solution;
  game.keys = keys;
  game.shards = scatterShards(size, seed, solution, keys, start, exit);
  game.keeper = { cell: start, previousCell: start, facing: 'east' };
  game.wardens = createWardens(config, size, solution);
  game.hearts = config.hearts;
  game.flares = 2;
  game.steps = 0;
  game.ticks = 0;
  game.timeMs = 0;
  game.trail = [start];
  game.explored = new Uint8Array(size * size);
  game.invulnerable = 0;
  game.mode = 'play';
  game.viewMode = size <= 32 ? 'full' : 'viewport';
  game.clickPath = [];
  game.heldDirection = null;
  revealAround(game, start, 4);
  showBanner(game, `LEVEL ${level}`, config.name.toUpperCase());
  announce(game, `Level ${level}: ${config.name}. Find ${config.keys} ember key${config.keys > 1 ? 's' : ''}, then escape.`);
}

/** Ember shards: optional detours worth score, off the solution spine. */
function scatterShards(size, seed, solution, keys, start, exit) {
  const onSolution = new Set(solution);
  const keyCells = new Set(keys.map((key) => key.cell));
  const shards = new Set();
  let state = seed ^ 0x51ab;
  const rand = () => {
    state = (Math.imul(state, 1103515245) + 12345) | 0;
    return ((state >>> 8) % 10000) / 10000;
  };
  const wanted = Math.floor(size * 0.9);
  let guard = 0;
  while (shards.size < wanted && guard++ < wanted * 40) {
    const cell = Math.floor(rand() * size * size);
    if (cell === start || cell === exit || keyCells.has(cell)) continue;
    if (onSolution.has(cell) && rand() < 0.75) continue;
    shards.add(cell);
  }
  return shards;
}

/** The map fills as you go: cells near the keeper become known. */
export function revealAround(game, cell, radius) {
  const { x, y } = cellXY(game.size, cell);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= game.size || ny >= game.size) continue;
      if (dx * dx + dy * dy <= radius * radius + 2) {
        game.explored[cellIndex(game.size, nx, ny)] = 1;
      }
    }
  }
}

export function keysHeld(game) {
  return game.keys.filter((key) => key.taken).length;
}

export function exitOpen(game) {
  return keysHeld(game) === game.keys.length;
}

export function showBanner(game, text, sub = '', seconds = 2.2) {
  game.banner = { text, sub, until: performance.now() + seconds * 1000 };
}

function announce(game, text) {
  game.announcement = text;
  if (statusLine) statusLine.textContent = text;
}

/** One game tick: keeper moves, wardens hunt, catches and pickups land. */
export function tickGame(game) {
  if (game.mode !== 'play' || game.frozen) return;
  game.ticks++;
  game.timeMs += TICK_MS;
  if (game.invulnerable > 0) game.invulnerable--;
  moveKeeper(game);
  const caught = tickWardens(game, game.ticks);
  if (caught.length > 0 && game.invulnerable === 0) {
    onCatch(game, caught[0]);
  }
}

function moveKeeper(game) {
  const keeper = game.keeper;
  keeper.previousCell = keeper.cell;
  let next = null;
  if (game.heldDirection) {
    const { x, y } = cellXY(game.size, keeper.cell);
    const nx = x + game.heldDirection.dx;
    const ny = y + game.heldDirection.dy;
    if (nx >= 0 && ny >= 0 && nx < game.size && ny < game.size) {
      const target = cellIndex(game.size, nx, ny);
      if (openNeighbours(game.walls, game.size, keeper.cell).includes(target)) {
        next = target;
        keeper.facing = game.heldDirection.name;
      }
    }
    game.clickPath = [];
  } else if (game.clickPath.length > 0) {
    next = game.clickPath.shift();
    const from = cellXY(game.size, keeper.cell);
    const to = cellXY(game.size, next);
    keeper.facing = to.x > from.x ? 'east' : to.x < from.x ? 'west' : to.y > from.y ? 'south' : 'north';
  }
  if (next === null) return;
  keeper.cell = next;
  game.steps++;
  game.trail.push(next);
  if (game.trail.length > 900) game.trail.splice(0, game.trail.length - 900);
  revealAround(game, next, 4);
  playStep();
  collectAt(game, next);
  if (next === game.exit && exitOpen(game)) onLevelClear(game);
}

function collectAt(game, cell) {
  for (const key of game.keys) {
    if (!key.taken && key.cell === cell) {
      key.taken = true;
      game.score += 250;
      playKey();
      if (exitOpen(game)) {
        showBanner(game, 'EXIT OPEN', 'RUN FOR THE GATE');
        playGateOpen();
        announce(game, 'All keys held. The exit gate is open.');
      } else {
        showBanner(game, `${keysHeld(game)}/${game.keys.length} KEYS`, 'THE GATE STAYS SHUT', 1.4);
        announce(game, `Key taken. ${keysHeld(game)} of ${game.keys.length}.`);
      }
    }
  }
  if (game.shards.has(cell)) {
    game.shards.delete(cell);
    game.totalShards++;
    game.score += 40;
    playShard();
    if (game.totalShards % 8 === 0) {
      game.flares++;
      showBanner(game, '+1 FLARE', 'SPACE TO BLAST', 1.2);
    }
  }
}

/** A catch costs one heart; the warden is banished to its spawn. */
function onCatch(game, warden) {
  game.hearts--;
  game.shake = 14;
  game.invulnerable = INVULNERABLE_TICKS;
  banishWarden(warden);
  playCatch();
  if (game.hearts <= 0) {
    game.mode = 'over';
    showBanner(game, 'THE DARK WINS', 'PRESS R TO RETRY', 30);
    playGameOver();
    announce(game, 'The wardens caught the keeper. Press R to retry the level.');
  } else {
    showBanner(game, 'CAUGHT!', `${game.hearts} HEART${game.hearts > 1 ? 'S' : ''} LEFT`, 1.4);
    announce(game, `Caught. ${game.hearts} hearts left.`);
  }
}

/** Stars for a clear: speed against the solution length, hearts kept. */
export function clearStars(game) {
  const par = game.solution.length * 2.4;
  let stars = 1;
  if (game.steps <= par) stars++;
  if (game.hearts === game.config.hearts) stars++;
  return stars;
}

function onLevelClear(game) {
  const timeBonus = Math.max(0, 900 - Math.floor(game.timeMs / 1000) * 2);
  game.score += 500 + timeBonus + game.hearts * 150;
  game.stars = clearStars(game);
  game.mode = game.level >= 3 ? 'won' : 'clear';
  showBanner(game, 'LEVEL CLEAR', game.mode === 'won' ? 'THE MAZE IS BEATEN' : 'PRESS ENTER', 30);
  playLevelClear();
  announce(game, `Level ${game.level} clear in ${game.steps} steps.`);
}

/** The flare tool: a burst of lantern light that stuns nearby wardens. */
export function useFlare(game) {
  if (game.mode !== 'play' || game.flares <= 0) return false;
  game.flares--;
  game.flareFxUntil = performance.now() + 450;
  const stunned = flareStun(game, FLARE_RADIUS, FLARE_STUN_TICKS);
  playFlare();
  showBanner(game, stunned > 0 ? 'WARDEN STUNNED' : 'FLARE!', '', 0.9);
  announce(game, stunned > 0 ? 'Flare stunned a warden.' : 'Flare burst.');
  return true;
}

/** Click-to-walk: route the keeper along the shortest path to a cell. */
export function walkTo(game, cell) {
  if (game.mode !== 'play') return;
  const path = shortestPath(game.walls, game.size, game.keeper.cell, cell);
  game.clickPath = path.slice(1);
  game.heldDirection = null;
}

export function toggleView(game) {
  game.viewMode = game.viewMode === 'full' ? 'viewport' : 'full';
}

export function toggleMute() {
  setMuted(!isMuted());
  return isMuted();
}

export function nextLevel(game) {
  if (game.mode === 'clear' || game.mode === 'won') {
    startLevel(game, game.level + 1);
  }
}

export function retryLevel(game) {
  startLevel(game, game.level);
}

// ---- boot -----------------------------------------------------------------

const shot = params.get('shot');
const seed = Number(params.get('seed') || 20261212) >>> 0;
const game = createGame(seed);
if (shot) applyShotScene(game, shot, startLevel, revealAround);
attachInput(canvas, game, { useFlare, walkTo, toggleView, toggleMute, nextLevel, retryLevel });

let lastTickAt = performance.now();
function frame(now) {
  if (!game.frozen && now - lastTickAt >= TICK_MS) {
    // Catch up at most two ticks so a stalled tab never teleports anyone.
    const due = Math.min(2, Math.floor((now - lastTickAt) / TICK_MS));
    for (let i = 0; i < due; i++) tickGame(game);
    lastTickAt += due * TICK_MS;
    if (now - lastTickAt > TICK_MS * 4) lastTickAt = now;
  }
  game.tickPhase = game.frozen ? 1 : Math.min(1, (now - lastTickAt) / TICK_MS);
  drawGame(canvas, game, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
