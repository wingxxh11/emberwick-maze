// levels.js — the campaign table. Each level's numbers were measured in
// headless playtests (thousands of simulated runs under greedy and
// cautious keeper policies) so that every level lands in the same band:
// death is possible, completion is earned, near misses happen often.
//
//   size     maze is size x size cells
//   braid    dead-end knock-through probability (loops = survivability)
//   speed    warden cells per keeper cell (the second warden is 0.2 slower)
//   repath   ticks between warden re-plans of their shortest path
//   wake     ticks the wardens sleep at the start of the level
//   sense    a warden only hunts while within this many cells (BFS)
//   spawn    'guard' = first warden waits at 70% of the solution path,
//            'far' = wardens start at the far corners of the maze
//   keys     ember keys on the solution path; the gate opens only with all
//   wardens  how many hunters share the maze
//   hearts   catches the keeper survives; a catch costs one heart

export const LEVEL_TABLE = [
  {
    name: 'The Shallows',
    size: 32, braid: 0.5, speed: 0.4, repath: 5, wake: 0,
    sense: 20, spawn: 'guard', keys: 1, wardens: 1, hearts: 3,
  },
  {
    name: 'The Drowned Halls',
    size: 48, braid: 0.5, speed: 0.8, repath: 5, wake: 120,
    sense: 20, spawn: 'far', keys: 3, wardens: 2, hearts: 3,
  },
  {
    name: 'The Sunken Heart',
    size: 64, braid: 0.25, speed: 1.0, repath: 5, wake: 120,
    sense: 20, spawn: 'far', keys: 3, wardens: 2, hearts: 3,
  },
];

/**
 * The config for a 1-based level number. Past the campaign's third level
 * the maze stays at the deepest size and the wardens quicken a little
 * each descent, so a finished run can keep going for score.
 */
export function levelConfig(level) {
  if (level <= LEVEL_TABLE.length) return { ...LEVEL_TABLE[level - 1] };
  const deep = LEVEL_TABLE[LEVEL_TABLE.length - 1];
  const extra = level - LEVEL_TABLE.length;
  return {
    ...deep,
    name: 'The Deepening Dark',
    speed: Math.min(1.3, deep.speed + extra * 0.05),
    braid: Math.max(0.15, deep.braid - extra * 0.02),
  };
}

/** Where the keys sit: spread along the solution so the route bends. */
export function keyFractions(keyCount) {
  if (keyCount === 1) return [0.5];
  if (keyCount === 2) return [1 / 3, 2 / 3];
  return [0.25, 0.5, 0.75];
}
