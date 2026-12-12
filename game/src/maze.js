// maze.js — maze generation, braiding, solving and distance fields.
// Walls are a bitmask per cell: N=1, E=2, S=4, W=8. The generator is an
// iterative recursive backtracker: it carves long winding corridors, so
// the solution reads as a journey and the player's trail tells a story.

import { seededRandom } from './random.js';

export const NORTH = 1;
export const EAST = 2;
export const SOUTH = 4;
export const WEST = 8;

export const DIRECTIONS = [
  { dx: 0, dy: -1, bit: NORTH, opposite: SOUTH, name: 'north' },
  { dx: 1, dy: 0, bit: EAST, opposite: WEST, name: 'east' },
  { dx: 0, dy: 1, bit: SOUTH, opposite: NORTH, name: 'south' },
  { dx: -1, dy: 0, bit: WEST, opposite: EAST, name: 'west' },
];

export function cellIndex(size, x, y) {
  return y * size + x;
}

export function cellXY(size, index) {
  return { x: index % size, y: Math.floor(index / size) };
}

/** Carve a perfect maze of size x size cells from the seed. */
export function generateMaze(size, seed) {
  const rand = seededRandom(seed);
  const walls = new Uint8Array(size * size).fill(15);
  const seen = new Uint8Array(size * size);
  const stack = [0];
  seen[0] = 1;
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const { x, y } = cellXY(size, current);
    const options = [];
    for (const dir of DIRECTIONS) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = cellIndex(size, nx, ny);
      if (!seen[next]) options.push({ next, dir });
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const { next, dir } = options[Math.floor(rand() * options.length)];
    walls[current] &= ~dir.bit;
    walls[next] &= ~dir.opposite;
    seen[next] = 1;
    stack.push(next);
  }
  return walls;
}

/**
 * Braid the maze: knock through a dead end's wall with probability
 * `factor`, turning cul-de-sacs into loops. Loops are the survivability
 * dial — they give the keeper a way around a warden instead of a trap.
 */
export function braidMaze(walls, size, factor, seed) {
  const rand = seededRandom(seed ^ 0x9e3779b9);
  const out = Uint8Array.from(walls);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = cellIndex(size, x, y);
      const open = DIRECTIONS.filter((dir) => !(out[index] & dir.bit));
      if (open.length !== 1) continue; // only dead ends get braided
      if (rand() >= factor) continue;
      const closed = DIRECTIONS.filter((dir) => {
        const nx = x + dir.dx;
        const ny = y + dir.dy;
        return (
          nx >= 0 && ny >= 0 && nx < size && ny < size && (out[index] & dir.bit)
        );
      });
      if (closed.length === 0) continue;
      const dir = closed[Math.floor(rand() * closed.length)];
      const next = cellIndex(size, x + dir.dx, y + dir.dy);
      out[index] &= ~dir.bit;
      out[next] &= ~dir.opposite;
    }
  }
  return out;
}

/** Neighbours reachable from a cell through open walls. */
export function openNeighbours(walls, size, index) {
  const { x, y } = cellXY(size, index);
  const result = [];
  for (const dir of DIRECTIONS) {
    if (walls[index] & dir.bit) continue;
    const nx = x + dir.dx;
    const ny = y + dir.dy;
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    result.push(cellIndex(size, nx, ny));
  }
  return result;
}

/**
 * Breadth-first distance field from one cell, plus the parent tree.
 * The wardens hunt on this field; the keeper's click-to-walk uses it too.
 */
export function distanceField(walls, size, from) {
  const dist = new Int32Array(size * size).fill(-1);
  const parent = new Int32Array(size * size).fill(-1);
  const queue = [from];
  dist[from] = 0;
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    for (const next of openNeighbours(walls, size, current)) {
      if (dist[next] !== -1) continue;
      dist[next] = dist[current] + 1;
      parent[next] = current;
      queue.push(next);
    }
  }
  return { dist, parent };
}

/** The shortest path from one cell to another, both ends included. */
export function shortestPath(walls, size, from, to) {
  const { dist, parent } = distanceField(walls, size, from);
  if (dist[to] < 0) return [];
  const path = [];
  for (let at = to; at !== -1; at = parent[at]) path.push(at);
  return path.reverse();
}

/** The cell a fraction of the way along a path (0 = start, 1 = end). */
export function pathFraction(path, fraction) {
  const at = Math.min(path.length - 1, Math.max(0, Math.round(fraction * (path.length - 1))));
  return path[at];
}

/** Count dead ends — the texture metric the difficulty dial is read by. */
export function deadEndCount(walls, size) {
  let count = 0;
  for (let index = 0; index < size * size; index++) {
    if (openNeighbours(walls, size, index).length === 1) count++;
  }
  return count;
}
