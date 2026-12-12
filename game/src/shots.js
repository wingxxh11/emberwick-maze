// shots.js — deterministic screenshot scenes. Each scene puts the real
// game into a genuine mid-run state (keeper partway along the solution,
// keys gathered, wardens hunting) and freezes it, so the screenshots are
// honest renders of the game's own code at a chosen moment.

import { cellXY, distanceField, pathFraction, shortestPath } from './maze.js';

/** Walk the keeper along the solution to a fraction, laying the trail. */
function walkSolution(game, fraction, revealAround) {
  const path = game.solution;
  const stop = Math.floor(fraction * (path.length - 1));
  game.trail = path.slice(Math.max(0, stop - 260), stop + 1);
  game.keeper.cell = path[stop];
  game.keeper.previousCell = path[Math.max(0, stop - 1)];
  game.steps = stop + 37;
  // The minimap remembers the whole journey, not just the drawn trail.
  for (const cell of path.slice(0, stop + 1)) revealAround(game, cell, 3);
  return path[stop];
}

function takeKeys(game, count) {
  game.keys.forEach((key, i) => { key.taken = i < count; });
}

/** Put a warden a few BFS cells from the keeper, visibly closing in. */
function placeWardenNear(game, warden, bfsDistance) {
  const { dist } = distanceField(game.walls, game.size, game.keeper.cell);
  const keeper = cellXY(game.size, game.keeper.cell);
  let best = null;
  let bestScore = Infinity;
  for (let cell = 0; cell < game.size * game.size; cell++) {
    if (dist[cell] !== bfsDistance) continue;
    const at = cellXY(game.size, cell);
    const euclid = Math.abs(at.x - keeper.x) + Math.abs(at.y - keeper.y);
    // Prefer a warden the camera can see: close on screen, not just in BFS.
    const score = Math.abs(euclid - bfsDistance) + euclid * 0.01;
    if (score < bestScore) { bestScore = score; best = cell; }
  }
  if (best !== null) {
    warden.cell = best;
    warden.previousCell = best;
    warden.hunting = true;
  }
}

function freeze(game, bannerText, bannerSub) {
  game.frozen = true;
  game.tickPhase = 1;
  game.banner = bannerText
    ? { text: bannerText, sub: bannerSub, until: performance.now() + 60000 }
    : null;
}

/**
 * The three scenes the dossier shows:
 *   cover — level 3 through the 24-cell lantern viewport, 2/3 keys held,
 *           a warden three cells away and closing, trail behind.
 *   full  — level 2 whole-maze view, both wardens in frame, flare burst
 *           stunning the nearer one.
 *   clear — level 3 at the open gate, 3/3 keys, level-clear stars.
 */
export function applyShotScene(game, shot, startLevel, revealAround) {
  if (shot === 'cover') {
    startLevel(game, 3);
    walkSolution(game, 0.7, revealAround);
    takeKeys(game, 2);
    game.hearts = 3;
    game.flares = 2;
    game.score = 1240;
    game.timeMs = 84 * 1000;
    game.viewMode = 'viewport';
    placeWardenNear(game, game.wardens[0], 3);
    game.wardens[1].cell = pathFraction(game.solution, 0.7);
    game.wardens[1].previousCell = game.wardens[1].cell;
    freeze(game, null, '');
  } else if (shot === 'full') {
    startLevel(game, 2);
    walkSolution(game, 0.46, revealAround);
    takeKeys(game, 1);
    game.hearts = 2;
    game.flares = 1;
    game.score = 860;
    game.timeMs = 63 * 1000;
    game.viewMode = 'full';
    placeWardenNear(game, game.wardens[0], 4);
    game.wardens[0].stunned = 14;
    game.wardens[0].hunting = false;
    game.wardens[1].cell = pathFraction(game.solution, 0.72);
    game.wardens[1].previousCell = game.wardens[1].cell;
    game.wardens[1].hunting = true;
    game.flareFxUntil = performance.now() + 260;
    freeze(game, 'WARDEN STUNNED', 'FLARE BURST');
  } else if (shot === 'clear') {
    startLevel(game, 3);
    const at = walkSolution(game, 0.985, revealAround);
    takeKeys(game, 3);
    game.hearts = 3;
    game.flares = 1;
    game.score = 2980;
    game.timeMs = 132 * 1000;
    game.viewMode = 'viewport';
    // Stand the keeper in open view with the gate in frame: the last
    // solution cell at least five cells from every viewport edge, so
    // neither keeper nor gate hides in the corner.
    const toExit = shortestPath(game.walls, game.size, at, game.exit);
    let stand = at;
    for (const cell of game.solution) {
      const { x, y } = cellXY(game.size, cell);
      if (x >= game.size - 12 && x <= game.size - 5 && y >= 4 && y <= 7) stand = cell;
    }
    const standAt = game.solution.indexOf(stand);
    game.trail = game.solution.slice(Math.max(0, standAt - 260), standAt + 1);
    game.keeper.cell = stand;
    game.keeper.previousCell = stand;
    void toExit;
    revealAround(game, game.exit, 5);
    game.wardens[0].cell = pathFraction(game.solution, 0.8);
    game.wardens[0].previousCell = game.wardens[0].cell;
    game.wardens[1].cell = pathFraction(game.solution, 0.55);
    game.wardens[1].previousCell = game.wardens[1].cell;
    game.mode = 'clear';
    game.stars = 3;
    freeze(game, 'LEVEL CLEAR', 'EXIT OPEN');
  }
}
