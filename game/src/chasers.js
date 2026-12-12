// chasers.js — the wardens: spectral hunters that stalk the keeper on
// shortest paths. A warden re-plans every few ticks, only hunts while it
// can sense the keeper within a BFS radius, and moves at a fixed ratio
// of the keeper's speed through an accumulator, so its pace is exact.

import { cellIndex, distanceField, openNeighbours, pathFraction } from './maze.js';

/**
 * Place the wardens for a level. The first warden guards the deep end of
 * the solution path or starts far away; the second enters at 70% of the
 * solution (or 35% when the first already guards there) and runs slower.
 */
export function createWardens(config, size, solution) {
  const wardens = [];
  const farCorners = [
    cellIndex(size, size - 1, 0),
    cellIndex(size, 0, size - 1),
  ];
  for (let i = 0; i < config.wardens; i++) {
    let spawn;
    if (i === 0 && config.spawn === 'guard') {
      spawn = pathFraction(solution, 0.7);
    } else if (i === 0) {
      spawn = farCorners[0];
    } else if (config.spawn === 'guard') {
      spawn = pathFraction(solution, 0.35);
    } else {
      spawn = pathFraction(solution, 0.7);
    }
    wardens.push({
      cell: spawn,
      spawn,
      previousCell: spawn,
      speed: i === 0 ? config.speed : Math.max(0.1, config.speed - 0.2),
      accumulator: 0,
      path: [],
      repathIn: 0,
      stunned: 0,
      hunting: false,
    });
  }
  return wardens;
}

/**
 * Advance every warden one tick. Returns the wardens that caught the
 * keeper this tick (sharing the keeper's cell, or swapping cells).
 * `tick` counts from the level start; wardens sleep through `wake`.
 */
export function tickWardens(state, tick) {
  const { config, walls, size, keeper, wardens } = state;
  const caught = [];
  if (tick < config.wake) return caught;
  for (const warden of wardens) {
    warden.previousCell = warden.cell;
    if (warden.stunned > 0) {
      warden.stunned--;
      warden.hunting = false;
      continue;
    }
    if (warden.repathIn <= 0) {
      const { dist, parent } = distanceField(walls, size, keeper.cell);
      const senseDistance = dist[warden.cell];
      warden.hunting = senseDistance >= 0 && senseDistance <= config.sense;
      warden.path = [];
      if (warden.hunting) {
        // Walk the parent tree from the warden down to the keeper.
        let at = warden.cell;
        while (at !== keeper.cell && at !== -1) {
          at = parent[at];
          if (at !== -1) warden.path.push(at);
        }
      }
      warden.repathIn = config.repath;
    }
    warden.repathIn--;
    if (!warden.hunting || warden.path.length === 0) continue;
    warden.accumulator += warden.speed;
    while (warden.accumulator >= 1 && warden.path.length > 0) {
      warden.accumulator -= 1;
      warden.cell = warden.path.shift();
      if (warden.cell === keeper.cell) break;
    }
    const swapped =
      warden.cell === keeper.previousCell && keeper.cell === warden.previousCell;
    if (warden.cell === keeper.cell || swapped) caught.push(warden);
  }
  return caught;
}

/** A flare burst: wardens within `radius` BFS cells are stunned. */
export function flareStun(state, radius, ticks) {
  const { walls, size, keeper, wardens } = state;
  const { dist } = distanceField(walls, size, keeper.cell);
  let stunned = 0;
  for (const warden of wardens) {
    if (dist[warden.cell] >= 0 && dist[warden.cell] <= radius) {
      warden.stunned = Math.max(warden.stunned, ticks);
      stunned++;
    }
  }
  return stunned;
}

/** Send a warden back to its spawn after it lands a catch. */
export function banishWarden(warden) {
  warden.cell = warden.spawn;
  warden.previousCell = warden.spawn;
  warden.path = [];
  warden.accumulator = 0;
  warden.repathIn = 0;
  warden.hunting = false;
}

/** The cells a warden could step to — used by its idle drift. */
export function wardenNeighbours(state, warden) {
  return openNeighbours(state.walls, state.size, warden.cell);
}
