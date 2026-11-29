// Rubik's Cube solver, written from scratch for the make.fun bounty
// rubiks-cube-solver-01-run-20261129.
//
// Herbert Kociemba's two-phase algorithm: phase 1 drives the cube into the
// subgroup H = <U, D, R2, F2, L2, B2> (every corner and edge oriented, the
// four E-slice edges back in the E slice); phase 2 solves inside H.  Both
// phases are iterative-deepening depth-first searches guided by exact
// pruning tables (breadth-first distances on coordinates of the cube).
//
// The search keeps going after its first solution and keeps the shortest one
// it finds, under a fixed NODE budget per cube -- never the wall clock -- so
// two runs on the same set write byte-identical answers.
//
// Coordinates:
//   phase 1: corner twist (3^7 = 2187), edge flip (2^11 = 2048),
//            E-slice combination (C(12,4) = 495)
//   phase 2: corner permutation (8! = 40320), U/D-edge permutation
//            (8! = 40320), E-slice permutation (4! = 24)
// Pruning tables pair each coordinate with the slice coordinate, which is
// what makes the phase-1 and phase-2 distance estimates tight.

export const FACES = 'URFDLB';
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- cubie model
// Corners 0..7: URF UFL ULB UBR DFR DLF DBL DRB
// Edges   0..11: UR UF UL UB DR DF DL DB FR FL BL BR
// A quarter turn T means: new cp[i] = old cp[T.cp[i]],
// new co[i] = (old co[T.cp[i]] + T.co[i]) % 3, and the same for edges mod 2.
const QT = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet layout of the 54-letter string (Kociemba order U, R, F, D, L, B,
// nine facelets each, read row by row as the face is seen from outside).
const fl = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// A cube as four plain arrays.  Identity: cp/ep count up, co/eo all zero.
function identity() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
           ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function copyCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
// Apply one quarter turn of face f (0..5) to cube c, in place.
function quarter(c, f) {
  const t = QT[f];
  const cp = c.cp, co = c.co, ep = c.ep, eo = c.eo;
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let i = 0; i < 8; i++) { ncp[i] = cp[t.cp[i]]; nco[i] = (co[t.cp[i]] + t.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { nep[i] = ep[t.ep[i]]; neo[i] = (eo[t.ep[i]] + t.eo[i]) % 2; }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
  return c;
}
// Apply move number m (face * 3 + power: 0 quarter, 1 half, 2 counter-quarter).
function applyMove(c, m) {
  const f = (m / 3) | 0;
  const n = (m % 3) + 1;
  for (let k = 0; k < n; k++) quarter(c, f);
  return c;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
// The cube a 54-letter facelet string names, or null when it names none.
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = identity();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------- combinatorics
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 12; k++) {
    if (k < 0 || k > n) CNK[n][k] = 0;
    else if (k === 0 || k === n) CNK[n][k] = 1;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}
// Lehmer code of a permutation of 0..n-1.
function permIndex(a, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function permFromIndex(idx, n, out) {
  const pool = [];
  for (let i = 0; i < n; i++) pool.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    out[i] = pool[q];
    pool.splice(q, 1);
  }
  return out;
}
// Colexicographic index of the sorted positions p[0..3] of four chosen items.
function combIndex(p) {
  return CNK[p[0]][1] + CNK[p[1]][2] + CNK[p[2]][3] + CNK[p[3]][4];
}
function combFromIndex(idx, out) {
  let rest = idx;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (CNK[p + 1][k] <= rest) p++;
    out[k - 1] = p;
    rest -= CNK[p][k];
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_CP = 40320, N_EP = 40320, N_SP = 24;

function twistOf(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
}
function flipOf(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
}
// Positions of the four E-slice edges (FR FL BL BR = 8..11), then their order.
// The combination index is mirrored (494 - comb) so the solved cube -- slice
// edges at positions 8,9,10,11 -- reads 0, as the search and pruning tables
// require of the identity.
function sliceOf(c) {
  const p = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) p.push(i);
  return (N_SLICE - 1) - combIndex(p);
}
function slicePermOf(c) {
  const q = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return permIndex(q, 4);
}
function cpOf(c) { return permIndex(c.cp, 8); }
function epOf(c) { return permIndex(c.ep.slice(0, 8), 8); }

function setTwist(c, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; parity += c.co[i]; v = (v / 3) | 0; }
  c.co[7] = (3 - (parity % 3)) % 3;
  return c;
}
function setFlip(c, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; parity += c.eo[i]; v = (v / 2) | 0; }
  c.eo[11] = (2 - (parity % 2)) % 2;
  return c;
}
function setSlice(c, v) {
  const p = combFromIndex((N_SLICE - 1) - v, [0, 0, 0, 0]);
  const rest = [];
  for (let i = 0; i < 12; i++) if (p.indexOf(i) < 0) rest.push(i);
  for (let k = 0; k < 4; k++) c.ep[p[k]] = 8 + k;
  for (let k = 0; k < 8; k++) c.ep[rest[k]] = k;
  return c;
}
function setCp(c, v) { permFromIndex(v, 8, c.cp); return c; }
function setEp(c, v) {
  permFromIndex(v, 8, c.ep);
  c.ep[8] = 8; c.ep[9] = 9; c.ep[10] = 10; c.ep[11] = 11;
  return c;
}
function setSlicePerm(c, v) {
  const q = permFromIndex(v, 4, [0, 0, 0, 0]);
  for (let k = 0; k < 4; k++) c.ep[8 + k] = 8 + q[k];
  return c;
}

// ---------------------------------------------------------------- tables
// Phase-2 moves (18-move numbering): U U2 U' R2 F2 D D2 D' L2 B2.
const P2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const FACE18 = [];
for (let m = 0; m < 18; m++) FACE18.push((m / 3) | 0);
// Moves allowed after a move of face f (7 = start): never the same face twice,
// and opposite faces only in the order U D, R L, F B (they commute).
function nextMoves(moves) {
  const out = [];
  for (let last = 0; last < 7; last++) {
    const list = [];
    for (const m of moves) {
      const f = FACE18[m];
      if (last === 6 || (f !== last && f !== last - 3)) list.push(m);
    }
    out.push(list);
  }
  return out;
}
const NEXT1 = nextMoves(Array.from({ length: 18 }, (_, m) => m));
const NEXT2 = nextMoves(P2).map((list) => list.map((m) => P2.indexOf(m)));

let T = null; // built once by initTables()

function buildMoveTable(size, setFn, getFn, moves) {
  const table = new Int32Array(size * moves.length);
  const c = identity();
  for (let i = 0; i < size; i++) {
    setFn(c, i);
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k];
      const save = copyCube(c);
      applyMove(c, m);
      table[i * moves.length + k] = getFn(c);
      c.cp = save.cp; c.co = save.co; c.ep = save.ep; c.eo = save.eo;
    }
  }
  return table;
}

function bfsPrune(size, moves, step) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = table[s] + 1;
    for (let k = 0; k < moves.length; k++) {
      const ns = step(s, moves[k]);
      if (table[ns] === 255) {
        table[ns] = d;
        queue[tail++] = ns;
      }
    }
  }
  return table;
}

export function initTables() {
  if (T) return T;
  const ALL18 = Array.from({ length: 18 }, (_, m) => m);
  const twistMove = buildMoveTable(N_TWIST, (c, v) => { c.cp = [0, 1, 2, 3, 4, 5, 6, 7]; c.co = [0, 0, 0, 0, 0, 0, 0, 0]; setTwist(c, v); }, twistOf, ALL18);
  const flipMove = buildMoveTable(N_FLIP, (c, v) => { c.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; c.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; setFlip(c, v); }, flipOf, ALL18);
  const sliceMove = buildMoveTable(N_SLICE, (c, v) => { c.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; setSlice(c, v); }, sliceOf, ALL18);
  const cpMove = buildMoveTable(N_CP, (c, v) => { c.cp = [0, 1, 2, 3, 4, 5, 6, 7]; c.co = [0, 0, 0, 0, 0, 0, 0, 0]; setCp(c, v); }, cpOf, P2);
  const epMove = buildMoveTable(N_EP, (c, v) => { c.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; c.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; setEp(c, v); }, epOf, P2);
  const spMove = buildMoveTable(N_SP, (c, v) => { c.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; setSlicePerm(c, v); }, slicePermOf, P2);

  // Pruning tables: (twist, slice), (flip, slice), (corner perm, slice perm),
  // (U/D edge perm, slice perm).  State s packs the two coordinates.
  const sliceTwist = bfsPrune(N_TWIST * N_SLICE, ALL18, (s, m) => {
    const slice = s % N_SLICE, twist = (s / N_SLICE) | 0;
    return twistMove[twist * 18 + m] * N_SLICE + sliceMove[slice * 18 + m];
  });
  const sliceFlip = bfsPrune(N_FLIP * N_SLICE, ALL18, (s, m) => {
    const slice = s % N_SLICE, flip = (s / N_SLICE) | 0;
    return flipMove[flip * 18 + m] * N_SLICE + sliceMove[slice * 18 + m];
  });
  const cpSlice = bfsPrune(N_CP * N_SP, P2.map((_, k) => k), (s, k) => {
    const sp = s % N_SP, cp = (s / N_SP) | 0;
    return cpMove[cp * 10 + k] * N_SP + spMove[sp * 10 + k];
  });
  const epSlice = bfsPrune(N_EP * N_SP, P2.map((_, k) => k), (s, k) => {
    const sp = s % N_SP, ep = (s / N_SP) | 0;
    return epMove[ep * 10 + k] * N_SP + spMove[sp * 10 + k];
  });

  T = { twistMove, flipMove, sliceMove, cpMove, epMove, spMove,
        sliceTwist, sliceFlip, cpSlice, epSlice };
  return T;
}

// ---------------------------------------------------------------- search
// Fixed work budget per cube, in search nodes.  Never the clock: the same
// cube always gets the same search, so the two graded runs agree byte for
// byte.  Tuned so ten cubes plus table building stay well inside 60 s.
const NODE_BUDGET = 25000000;
const MAX_LEN = 22;

export function solveCubeStats(facelets, nodeBudget = NODE_BUDGET, maxD2Gap = Infinity) {
  const tables = initTables();
  const start = cubeFromFacelets(facelets);
  if (start === null) return null;
  const { twistMove, flipMove, sliceMove, cpMove, epMove, spMove,
          sliceTwist, sliceFlip, cpSlice, epSlice } = tables;

  const twist0 = twistOf(start), flip0 = flipOf(start), slice0 = sliceOf(start);
  const path = new Int8Array(64);
  let best = null;
  let bestLen = MAX_LEN + 1;
  let spent = 0;
  let stop = false;
  let fallback = false;

  const dist1 = (twist, flip, slice) => {
    const a = sliceFlip[flip * N_SLICE + slice];
    const b = sliceTwist[twist * N_SLICE + slice];
    return a > b ? a : b;
  };
  const dist2 = (cp, ep, sp) => {
    const a = cpSlice[cp * N_SP + sp];
    const b = epSlice[ep * N_SP + sp];
    return a > b ? a : b;
  };

  function phase2(depth, togo, cp, ep, sp, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
    if (dist2(cp, ep, sp) > togo) return false;
    const next = NEXT2[last];
    for (let i = 0; i < next.length; i++) {
      const k = next[i];
      path[depth] = P2[k];
      if (phase2(depth + 1, togo - 1, cpMove[cp * 10 + k], epMove[ep * 10 + k], spMove[sp * 10 + k], FACE18[P2[k]])) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    const c = copyCube(start);
    for (let i = 0; i < d1; i++) applyMove(c, path[i]);
    const cp = cpOf(c), ep = epOf(c), sp = slicePermOf(c);
    const last = d1 === 0 ? 6 : FACE18[path[d1 - 1]];
    const d2min = dist2(cp, ep, sp);
    const gap = fallback ? 0 : maxD2Gap;
    for (let d2 = d2min; d2 <= d2min + gap && d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, cp, ep, sp, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (fallback) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, twist, flip, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      // In H exactly when twist, flip and slice are all zero.  Skip when the
      // last phase-1 move is itself a phase-2 move: the same total solution
      // is found from the shorter phase 1 with one more phase-2 move.
      if (twist === 0 && flip === 0 && slice === 0 &&
          (depth === 0 || P2.indexOf(path[depth - 1]) < 0)) startPhase2(depth);
      return;
    }
    if (dist1(twist, flip, slice) > togo) return;
    const next = NEXT1[last];
    for (let i = 0; i < next.length; i++) {
      const m = next[i];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m],
        FACE18[m]);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, twist0, flip0, slice0, 6);
  }
  if (best === null) {
    // Safety net: a fresh, cheap pass that stops at the first solution it
    // finds (phase 2 only at its lower bound), so a cube is never left
    // unanswered even if the improving search spent its whole budget.
    spent = 0;
    stop = false;
    fallback = true;
    bestLen = MAX_LEN + 1;
    for (let d1 = 0; d1 < bestLen && !stop; d1++) {
      phase1(0, d1, twist0, flip0, slice0, 6);
    }
  }
  return { moves: best, nodes: spent, stopped: stop, bestLen };
}

export function solveCube(facelets, nodeBudget = NODE_BUDGET) {
  return solveCubeStats(facelets, nodeBudget).moves;
}

// Test-only handle on the internals (harmless in the entry).
export const _internals = { QT, identity, copyCube, quarter, applyMove, isSolved,
  twistOf, flipOf, sliceOf, slicePermOf, cpOf, epOf,
  setTwist, setFlip, setSlice, setCp, setEp, setSlicePerm,
  combIndex, combFromIndex, permIndex, permFromIndex };
