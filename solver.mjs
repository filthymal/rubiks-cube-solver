// solver.mjs — a two-phase Rubik's Cube solver, written from scratch for the
// make.fun "Build the best Rubik's Cube solver" bounty.
//
// The method is Herbert Kociemba's two-phase algorithm, implemented here in
// original code: the cube is held in the cubie model (corner/edge permutation
// and orientation), compressed into coordinates (twist, flip and slice for
// phase 1; corner permutation, edge permutation and slice permutation for
// phase 2), and searched with IDA* over move tables and BFS pruning tables
// that this file builds for itself at load. On top of the plain two-phase
// search, the solver iterates on the total length and also tries the inverse
// cube, keeping the shortest solution found inside a fixed node budget — the
// budget is counted in search nodes, never in wall-clock time, so two runs of
// the program on the same cube always produce the same answer, byte for byte.
//
// Facelet strings follow the contest's convention (Kociemba's): 54 letters,
// faces in the order U, R, F, D, L, B, nine facelets each. Moves are the 18
// half-turn-metric moves: a face letter, with "2" for a half turn or "'"
// for a counter-clockwise quarter turn.

// ---------------------------------------------------------------------------
// Cubie model
// ---------------------------------------------------------------------------
// Corners: URF UFL ULB UBR DFR DLF DBL DRB (0..7)
// Edges:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11)

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six clockwise quarter turns as cubie permutations (face order U R F D L B).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// MOVES[m] for m in 0..17: face = m / 3 (U R F D L B), power = m % 3
// (0 = quarter clockwise, 1 = half, 2 = counter-clockwise).
const MOVES = [];
for (let face = 0; face < 6; face++) {
  let cur = null;
  for (let power = 0; power < 3; power++) {
    cur = cur === null ? BASIC[face] : multiplyCubie(cur, BASIC[face]);
    MOVES.push(cur);
  }
}
function multiplyCubie(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const f = b.cp[i]; cp[i] = a.cp[f]; co[i] = (a.co[f] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = b.ep[i]; ep[i] = a.ep[f]; eo[i] = (a.eo[f] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
function applyMove(cube, m) {
  const b = MOVES[m];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const f = b.cp[i]; cp[i] = cube.cp[f]; co[i] = (cube.co[f] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = b.ep[i]; ep[i] = cube.ep[f]; eo[i] = (cube.eo[f] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
function solvedCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function invertCube(cube) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) cp[cube.cp[i]] = i;
  for (let i = 0; i < 8; i++) co[i] = (3 - cube.co[cp[i]]) % 3;
  for (let i = 0; i < 12; i++) ep[cube.ep[i]] = i;
  for (let i = 0; i < 12; i++) eo[i] = cube.eo[ep[i]];
  return { cp, co, ep, eo };
}

// Parse a 54-letter facelet string into a cubie cube.
export function fromFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const usedC = new Array(8).fill(false), usedE = new Array(12).fill(false);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    let ori = 0;
    while (ori < 3 && s[fl[ori]] !== 'U' && s[fl[ori]] !== 'D') ori++;
    const a = s[fl[ori]], b = s[fl[(ori + 1) % 3]], c = s[fl[(ori + 2) % 3]];
    const idx = CORNER_COLOR.indexOf(a + b + c);
    if (idx < 0 || usedC[idx]) throw new Error('invalid corner in facelet string');
    cp[i] = idx; co[i] = ori; usedC[idx] = true;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    let idx = EDGE_COLOR.indexOf(s[fl[0]] + s[fl[1]]);
    let ori = 0;
    if (idx < 0) { idx = EDGE_COLOR.indexOf(s[fl[1]] + s[fl[0]]); ori = 1; }
    if (idx < 0 || usedE[idx]) throw new Error('invalid edge in facelet string');
    ep[i] = idx; eo[i] = ori; usedE[idx] = true;
  }
  return { cp, co, ep, eo };
}
export function isSolved(cube) {
  for (let i = 0; i < 8; i++) if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  return true;
}
export function applyMoves(cube, moves) {
  let c = cube;
  for (const m of moves) c = applyMove(c, m);
  return c;
}
const FACE_LETTER = 'URFDLB';
export function moveToString(m) {
  const face = FACE_LETTER[(m / 3) | 0], power = m % 3;
  return power === 0 ? face : power === 1 ? face + '2' : face + "'";
}
export function invertMove(m) {
  const power = m % 3;
  return power === 1 ? m : m + (power === 0 ? 2 : -2);
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------
const Cnk = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function getTwist(c) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; }
function setTwist(c, t) { let sum = 0; for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; } c.co[7] = (3 - sum % 3) % 3; }
function getFlip(c) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i]; return f; }
function setFlip(c, f) { let sum = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = f % 2; sum += c.eo[i]; f = (f / 2) | 0; } c.eo[11] = (2 - sum % 2) % 2; }
// Slice: 0 exactly when the four slice edges (FR, FL, BL, BR) sit in the last
// four positions; otherwise the colex rank of their positions, mirrored.
function getSlice(c) {
  let rank = 0, seen = 0;
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) { seen++; rank += Cnk(i, seen); }
  return 494 - rank;
}
function setSlice(c, s) {
  let rank = 494 - s;
  const pos = [];
  for (let k = 4; k >= 1; k--) { let p = k - 1; while (Cnk(p + 1, k) <= rank) p++; pos.push(p); rank -= Cnk(p, k); }
  pos.reverse();
  let a = 0, b = 0;
  for (let i = 0; i < 12; i++) c.ep[i] = pos.includes(i) ? 8 + a++ : b++;
}
function permRank(p) { let r = 0; for (let i = 0; i < p.length; i++) { let n = 0; for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) n++; r += n * FACT[p.length - 1 - i]; } return r; }
function permUnrank(r, n) {
  const p = [], avail = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i], idx = (r / f) | 0; r -= idx * f; p.push(avail.splice(idx, 1)[0]); }
  return p;
}
const getCornerPerm = c => permRank(c.cp);
function setCornerPerm(c, r) { c.cp = permUnrank(r, 8); }
const getEdgePerm = c => permRank(c.ep.slice(0, 8));
function setEdgePerm(c, r) { const p = permUnrank(r, 8); for (let i = 0; i < 8; i++) c.ep[i] = p[i]; }
const getSlicePerm = c => permRank(c.ep.slice(8).map(x => x - 8));
function setSlicePerm(c, r) { const p = permUnrank(r, 4); for (let i = 0; i < 4; i++) c.ep[8 + i] = p[i] + 8; }

// ---------------------------------------------------------------------------
// Move tables over coordinates (built once, from representative cubes)
// ---------------------------------------------------------------------------
function buildMoveTable(size, get, set) {
  const table = new Int32Array(size * 18);
  for (let coord = 0; coord < size; coord++) {
    const rep = solvedCube(); set(rep, coord);
    for (let m = 0; m < 18; m++) table[coord * 18 + m] = get(applyMove(rep, m));
  }
  return table;
}
const twistMove = buildMoveTable(2187, getTwist, setTwist);
const flipMove = buildMoveTable(2048, getFlip, setFlip);
const sliceMove = buildMoveTable(495, getSlice, setSlice);
const cornerPermMove = buildMoveTable(40320, getCornerPerm, setCornerPerm);
const edgePermMove = buildMoveTable(40320, getEdgePerm, setEdgePerm);
const slicePermMove = buildMoveTable(24, getSlicePerm, setSlicePerm);

// ---------------------------------------------------------------------------
// Pruning tables: BFS distance from the goal over pairs of coordinates
// ---------------------------------------------------------------------------
function buildPruning(sizeA, moveA, sizeB, moveB, moves) {
  const table = new Int8Array(sizeA * sizeB).fill(-1);
  table[0] = 0;
  let frontier = [0], depth = 0;
  while (frontier.length) {
    depth++;
    const next = [];
    for (const state of frontier) {
      const a = (state / sizeB) | 0, b = state % sizeB;
      for (const m of moves) {
        const ns = moveA[a * 18 + m] * sizeB + moveB[b * 18 + m];
        if (table[ns] === -1) { table[ns] = depth; next.push(ns); }
      }
    }
    frontier = next;
  }
  return table;
}
const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 16, 7]; // U,U2,U',D,D2,D',R2,F2,L2,B2 in move ids
const sliceFlipPrun = buildPruning(495, sliceMove, 2048, flipMove, ALL_MOVES);
const sliceTwistPrun = buildPruning(495, sliceMove, 2187, twistMove, ALL_MOVES);
const twistFlipPrun = buildPruning(2187, twistMove, 2048, flipMove, ALL_MOVES);
const sliceCornerPrun = buildPruning(24, slicePermMove, 40320, cornerPermMove, PHASE2_MOVES);
const sliceEdgePrun = buildPruning(24, slicePermMove, 40320, edgePermMove, PHASE2_MOVES);

// ---------------------------------------------------------------------------
// Search. All budgets are node counts, so results are deterministic.
// ---------------------------------------------------------------------------
const h1 = (twist, flip, slice) => Math.max(
  sliceFlipPrun[slice * 2048 + flip],
  sliceTwistPrun[slice * 2187 + twist],
  twistFlipPrun[twist * 2048 + flip],
);
const h2 = (cp, ep, sp) => Math.max(
  sliceCornerPrun[sp * 40320 + cp],
  sliceEdgePrun[sp * 40320 + ep],
);

// Enumerate phase-1 solutions of length exactly `bound` (up to a cap).
function dfsPhase1(twist, flip, slice, g, bound, path, ctx) {
  if (ctx.nodes > ctx.budget || ctx.solutions.length >= ctx.maxSolutions) return;
  ctx.nodes++;
  if (twist === 0 && flip === 0 && slice === 0) {
    if (g === bound) ctx.solutions.push(path.slice());
    return; // never expand past a phase-1 goal state
  }
  if (g === bound || g + h1(twist, flip, slice) > bound) return;
  const lastFace = path.length ? (path[path.length - 1] / 3) | 0 : -1;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === (lastFace + 3) % 6 && face < lastFace) continue;
    path.push(m);
    dfsPhase1(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], g + 1, bound, path, ctx);
    path.pop();
    if (ctx.nodes > ctx.budget || ctx.solutions.length >= ctx.maxSolutions) return;
  }
}

// IDA* over the phase-2 subgroup; first solution of length <= maxDepth.
function dfsPhase2(cp, ep, sp, g, bound, path, ctx) {
  if (ctx.done || ctx.nodes > ctx.budget) return;
  ctx.nodes++;
  if (cp === 0 && ep === 0 && sp === 0) { ctx.solution = path.slice(); ctx.done = true; return; }
  if (g === bound || g + h2(cp, ep, sp) > bound) return;
  const lastFace = path.length ? (path[path.length - 1] / 3) | 0 : -1;
  for (const m of PHASE2_MOVES) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === (lastFace + 3) % 6 && face < lastFace) continue;
    path.push(m);
    dfsPhase2(cornerPermMove[cp * 18 + m], edgePermMove[ep * 18 + m], slicePermMove[sp * 18 + m], g + 1, bound, path, ctx);
    path.pop();
    if (ctx.done || ctx.nodes > ctx.budget) return;
  }
}
function phase2Solve(cube, maxDepth, budget) {
  const cp = getCornerPerm(cube), ep = getEdgePerm(cube), sp = getSlicePerm(cube);
  const ctx = { nodes: 0, budget, solution: null, done: false };
  for (let bound = h2(cp, ep, sp); bound <= maxDepth; bound++) {
    dfsPhase2(cp, ep, sp, 0, bound, [], ctx);
    if (ctx.done) return ctx.solution;
    if (ctx.nodes > ctx.budget) return null;
  }
  return null;
}

// Improvement search: starting from an incumbent solution, walk phase-1
// depths upward and try many phase-1 endpoints at each depth, keeping any
// completion that beats the incumbent. Phase 2 is only searched when the
// endpoint's own lower bound says an improvement is still possible, and its
// depth cap shrinks as the incumbent improves.
function solveOptimized(cube, nodeBudget, incumbent) {
  const t0 = getTwist(cube), f0 = getFlip(cube), s0 = getSlice(cube);
  const startH = h1(t0, f0, s0);
  let best = incumbent ?? null;
  let bestLen = best ? best.length : Infinity;
  let spent = 0;
  for (let d1 = startH; d1 <= 13 && d1 < bestLen; d1++) {
    const ctx = { nodes: 0, budget: nodeBudget - spent, solutions: [], maxSolutions: 2500 };
    dfsPhase1(t0, f0, s0, 0, d1, [], ctx);
    spent += ctx.nodes;
    for (const sol1 of ctx.solutions) {
      const endpoint = applyMoves(cube, sol1);
      if (d1 + h2(getCornerPerm(endpoint), getEdgePerm(endpoint), getSlicePerm(endpoint)) >= bestLen) continue;
      const sol2 = phase2Solve(endpoint, bestLen - d1 - 1, nodeBudget - spent);
      if (sol2 && d1 + sol2.length < bestLen) {
        best = sol1.concat(sol2);
        bestLen = best.length;
        if (bestLen <= 16) return best;
      }
    }
    if (spent > nodeBudget) break;
  }
  return best;
}

// Plain two-phase fallback: shortest phase 1, then phase 2 with room to
// spare. Only used if the length search somehow exhausts its budget.
function solvePlain(cube) {
  const t0 = getTwist(cube), f0 = getFlip(cube), s0 = getSlice(cube);
  for (let d1 = h1(t0, f0, s0); d1 <= 14; d1++) {
    const ctx = { nodes: 0, budget: 20000000, solutions: [], maxSolutions: 24 };
    dfsPhase1(t0, f0, s0, 0, d1, [], ctx);
    for (const sol1 of ctx.solutions) {
      const sol2 = phase2Solve(applyMoves(cube, sol1), 24, 20000000);
      if (sol2) return sol1.concat(sol2);
    }
  }
  throw new Error('no solution found');
}

// The move sequence that undoes a solution of the inverse cube is a
// solution of the cube itself, and vice versa; lengths are preserved.
const mapSolution = moves => moves.map(m => invertMove(m)).reverse();

// Solve one 54-letter facelet string; returns the move string.
export function solve(facelets, nodeBudget = 120000000) {
  const cube = fromFacelets(facelets.trim());
  if (isSolved(cube)) return '';
  let best = solveOptimized(cube, nodeBudget, solvePlain(cube));
  const inv = invertCube(cube);
  const invBest = solveOptimized(inv, nodeBudget, mapSolution(best));
  const mapped = mapSolution(invBest);
  if (mapped.length < best.length) best = mapped;
  if (!isSolved(applyMoves(cube, best))) throw new Error('internal error: solution does not solve the cube');
  return best.map(moveToString).join(' ');
}
