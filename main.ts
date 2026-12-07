// Rubik's Cube solver — Kociemba two-phase algorithm, from scratch.
// Runtime: Node 22, `node /bot/main.ts` — no dependencies, stdlib only.
//
// Input / output (make.fun rubiks-cube-solver-01 contract):
//   The input directory ($MAKEFUN_INPUT_DIR, default /input) holds one
//   directory per instance; each holds cube.txt with a 54-letter facelet
//   string. Facelet order is Kociemba's: U,R,F,D,L,B, 9 each.
//   For each instance the solver writes $MAKEFUN_OUTPUT_DIR/<id>/solution.txt
//   (default /output) holding one solution: space-separated moves in the
//   half-turn metric (e.g. "R U' F2").
//
// Deterministic: tables and search use no clock and no randomness.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------- geometry
// Directions: 0:+x 1:-x 2:+y 3:-y 4:+z 5:-z
const DIRV: number[][] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];
// Corner positions (URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB) as xyz
const CPOS: number[][] = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
// Corner facelet directions in Kociemba facelet-triple order
const CDIR: number[][] = [
  [2, 0, 4], [2, 4, 1], [2, 1, 5], [2, 5, 0],
  [3, 4, 0], [3, 1, 4], [3, 5, 1], [3, 0, 5],
];
// Edge positions (UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR)
const EPOS: number[][] = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
const EDIR: number[][] = [
  [2, 0], [2, 4], [2, 1], [2, 5],
  [3, 0], [3, 4], [3, 1], [3, 5],
  [4, 0], [4, 1], [5, 1], [5, 0],
];
// Faces in move order U,R,F,D,L,B. Axis: U/D=0, R/L=1, F/B=2. Side: first=0.
const FACE_AXIS = [0, 1, 2, 0, 1, 2];
const FACE_SIDE = [0, 0, 0, 1, 1, 1];

function inLayer(face: number, p: number[]): boolean {
  if (face === 0) return p[1] === 1;
  if (face === 3) return p[1] === -1;
  if (face === 1) return p[0] === 1;
  if (face === 4) return p[0] === -1;
  if (face === 2) return p[2] === 1;
  return p[2] === -1;
}
// One clockwise quarter turn of a vector (position or direction).
function rotVec(face: number, v: number[]): number[] {
  const x = v[0], y = v[1], z = v[2];
  switch (face) {
    case 0: return [-z, y, x];   // U
    case 3: return [z, y, -x];   // D
    case 1: return [x, z, -y];   // R
    case 4: return [x, -z, y];   // L
    case 2: return [y, -x, z];   // F
    default: return [-y, x, z];  // B
  }
}
function dirIndex(v: number[]): number {
  for (let i = 0; i < 6; i++)
    if (DIRV[i][0] === v[0] && DIRV[i][1] === v[1] && DIRV[i][2] === v[2]) return i;
  throw new Error("bad direction");
}
function posIndex(list: number[][], p: number[]): number {
  for (let i = 0; i < list.length; i++)
    if (list[i][0] === p[0] && list[i][1] === p[1] && list[i][2] === p[2]) return i;
  throw new Error("bad position");
}

// Per-move transitions. Move id = face*3 + (quarterTurns-1), 18 moves.
// cTrans[m][i] = [newCornerPos, dirMapForThatCorner] ; eTrans likewise.
const cPosMap: number[][] = [];
const ePosMap: number[][] = [];
const cDirMap: number[][][] = []; // [move][corner][6]
const eDirMap: number[][][] = [];
for (let face = 0; face < 6; face++) {
  for (let power = 1; power <= 3; power++) {
    const cp: number[] = new Array(8);
    const ep: number[] = new Array(12);
    const cdm: number[][] = [];
    const edm: number[][] = [];
    for (let i = 0; i < 8; i++) {
      let p = CPOS[i];
      const dm = [0, 1, 2, 3, 4, 5];
      if (inLayer(face, p)) {
        for (let t = 0; t < power; t++) p = rotVec(face, p);
        for (let d = 0; d < 6; d++) {
          let v = DIRV[d];
          for (let t = 0; t < power; t++) v = rotVec(face, v);
          dm[d] = dirIndex(v);
        }
      }
      cp[i] = posIndex(CPOS, p);
      cdm.push(dm);
    }
    for (let i = 0; i < 12; i++) {
      let p = EPOS[i];
      const dm = [0, 1, 2, 3, 4, 5];
      if (inLayer(face, p)) {
        for (let t = 0; t < power; t++) p = rotVec(face, p);
        for (let d = 0; d < 6; d++) {
          let v = DIRV[d];
          for (let t = 0; t < power; t++) v = rotVec(face, v);
          dm[d] = dirIndex(v);
        }
      }
      ep[i] = posIndex(EPOS, p);
      edm.push(dm);
    }
    cPosMap.push(cp); ePosMap.push(ep); cDirMap.push(cdm); eDirMap.push(edm);
  }
}

// ---------------------------------------------------------------- combinatorics
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 12; k++) {
    if (k < 0 || k > n) BINOM[n].push(0);
    else if (k === 0 || k === n) BINOM[n].push(1);
    else BINOM[n].push(BINOM[n - 1][k - 1] + BINOM[n - 1][k]);
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permRank(p: number[]): number {
  const n = p.length;
  let rank = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    rank += c * FACT[n - 1 - i];
  }
  return rank;
}
function permUnrank(rank: number, n: number): number[] {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = Math.floor(rank / f);
    rank -= idx * f;
    p.push(avail.splice(idx, 1)[0]);
  }
  return p;
}
function sliceRank(ep: number[]): number {
  // positions of slice cubies (values 8..11)
  let rank = 0, seen = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) { seen++; rank += BINOM[i][seen]; }
  }
  return rank;
}
function slicePositions(rank: number): number[] {
  const pos: number[] = new Array(4);
  for (let j = 3; j >= 0; j--) {
    let p = j;
    while (BINOM[p + 1][j + 1] <= rank) p++;
    pos[j] = p;
    rank -= BINOM[p][j + 1];
  }
  return pos;
}

// ---------------------------------------------------------------- coordinates
function twistDecode(coord: number): number[] {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = coord % 3;
    sum += co[i];
    coord = Math.floor(coord / 3);
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function twistEncode(co: number[]): number {
  let c = 0;
  for (let i = 0; i < 7; i++) c = c * 3 + co[i];
  return c;
}
function flipDecode(coord: number): number[] {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = coord % 2;
    sum += eo[i];
    coord = Math.floor(coord / 2);
  }
  eo[11] = sum % 2;
  return eo;
}
function flipEncode(eo: number[]): number {
  let c = 0;
  for (let i = 0; i < 11; i++) c = c * 2 + eo[i];
  return c;
}

// ------------------------------------------------- move tables via token sim
// A "token" is the marked (U/D resp. primary) sticker of a cubie, or the cubie
// identity for permutation coordinates. Applying a move rotates tokens in the
// turned layer; coordinates are re-encoded from the resulting token layout.
function buildTwistMove(): Int32Array {
  const tab = new Int32Array(2187 * 18);
  for (let coord = 0; coord < 2187; coord++) {
    const co = twistDecode(coord);
    const prim = co.map((c, i) => CDIR[i][c]);
    for (let m = 0; m < 18; m++) {
      const nco = new Array(8).fill(0);
      for (let i = 0; i < 8; i++) {
        const np = cPosMap[m][i];
        const nd = cDirMap[m][i][prim[i]];
        nco[np] = CDIR[np].indexOf(nd);
      }
      tab[coord * 18 + m] = twistEncode(nco);
    }
  }
  return tab;
}
function buildFlipMove(): Int32Array {
  const tab = new Int32Array(2048 * 18);
  for (let coord = 0; coord < 2048; coord++) {
    const eo = flipDecode(coord);
    const prim = eo.map((e, i) => EDIR[i][e]);
    for (let m = 0; m < 18; m++) {
      const neo = new Array(12).fill(0);
      for (let i = 0; i < 12; i++) {
        const np = ePosMap[m][i];
        const nd = eDirMap[m][i][prim[i]];
        neo[np] = nd === EDIR[np][0] ? 0 : 1;
      }
      tab[coord * 18 + m] = flipEncode(neo);
    }
  }
  return tab;
}
function buildSliceMove(): Int32Array {
  const tab = new Int32Array(495 * 18);
  for (let coord = 0; coord < 495; coord++) {
    const pos = slicePositions(coord);
    for (let m = 0; m < 18; m++) {
      const ep = new Array(12).fill(0);
      let v = 0;
      for (let i = 0; i < 12; i++) if (!pos.includes(i)) ep[i] = v++;
      pos.forEach((p, k) => { ep[ePosMap[m][p]] = 8 + k; });
      tab[coord * 18 + m] = sliceRank(ep);
    }
  }
  return tab;
}
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U*,D*,R2,L2,F2,B2
function buildPermMoves(): { cp: Int32Array; ep: Int32Array; sp: Int32Array } {
  const cpT = new Int32Array(40320 * 18);
  const epT = new Int32Array(40320 * 18);
  const spT = new Int32Array(24 * 18);
  for (let coord = 0; coord < 40320; coord++) {
    const perm = permUnrank(coord, 8);
    for (const m of PHASE2_MOVES) {
      const nperm = new Array(8);
      for (let i = 0; i < 8; i++) nperm[cPosMap[m][i]] = perm[i];
      cpT[coord * 18 + m] = permRank(nperm);
      const eperm = new Array(8);
      for (let i = 0; i < 8; i++) eperm[ePosMap[m][i]] = perm[i];
      epT[coord * 18 + m] = permRank(eperm);
    }
  }
  for (let coord = 0; coord < 24; coord++) {
    const perm = permUnrank(coord, 4);
    for (const m of PHASE2_MOVES) {
      const nperm = new Array(4);
      for (let i = 0; i < 4; i++) nperm[ePosMap[m][8 + i] - 8] = perm[i];
      spT[coord * 18 + m] = permRank(nperm);
    }
  }
  return { cp: cpT, ep: epT, sp: spT };
}

// ---------------------------------------------------------------- pruning
function buildPrune(nA: number, nB: number, tabA: Int32Array, tabB: Int32Array, moves: number[], startA: number = 0): Uint8Array {
  const size = nA * nB;
  const dist = new Uint8Array(size).fill(255);
  dist[startA * nB] = 0;
  const qa = new Int32Array(size);
  const qb = new Int32Array(size);
  let head = 0, tail = 0;
  qa[tail] = startA; qb[tail] = 0; tail++;
  while (head < tail) {
    const a = qa[head], b = qb[head]; head++;
    const d = dist[a * nB + b] + 1;
    const aBase = a * 18, bBase = b * 18;
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k];
      const na = tabA[aBase + m], nb = tabB[bBase + m];
      const idx = na * nB + nb;
      if (dist[idx] === 255) {
        dist[idx] = d;
        qa[tail] = na; qb[tail] = nb; tail++;
      }
    }
  }
  return dist;
}

const ALL_MOVES: number[] = [];
for (let i = 0; i < 18; i++) ALL_MOVES.push(i);

const T0 = Date.now();
function lap(msg: string): void { if (process.env.SOLVER_DEBUG) console.error(msg, Date.now() - T0, "ms"); }
const twistMove = buildTwistMove(); lap("twistMove");
const flipMove = buildFlipMove(); lap("flipMove");
const sliceMove = buildSliceMove(); lap("sliceMove");
const permMoves = buildPermMoves(); lap("permMoves");
const pruneST = buildPrune(495, 2187, sliceMove, twistMove, ALL_MOVES, 494); lap("pruneST");
const pruneSF = buildPrune(495, 2048, sliceMove, flipMove, ALL_MOVES, 494); lap("pruneSF");
const pruneCP = buildPrune(24, 40320, permMoves.sp, permMoves.cp, PHASE2_MOVES); lap("pruneCP");
const pruneEP = buildPrune(24, 40320, permMoves.sp, permMoves.ep, PHASE2_MOVES); lap("pruneEP");

// ---------------------------------------------------------------- facelets
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = [
  ["U", "R", "F"], ["U", "F", "L"], ["U", "L", "B"], ["U", "B", "R"],
  ["D", "F", "R"], ["D", "L", "F"], ["D", "B", "L"], ["D", "R", "B"],
];
const EDGE_COLOR = [
  ["U", "R"], ["U", "F"], ["U", "L"], ["U", "B"],
  ["D", "R"], ["D", "F"], ["D", "L"], ["D", "B"],
  ["F", "R"], ["F", "L"], ["B", "L"], ["B", "R"],
];
interface CubeState { cp: number[]; co: number[]; ep: number[]; eo: number[] }
function parseCube(s: string): CubeState {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((f) => s[f]);
    let found = -1;
    for (let j = 0; j < 8; j++) {
      const cc = CORNER_COLOR[j];
      if (cc.includes(cols[0]) && cc.includes(cols[1]) && cc.includes(cols[2])) { found = j; break; }
    }
    if (found < 0) throw new Error("bad corner at " + i);
    cp[i] = found;
    co[i] = cols.indexOf(CORNER_COLOR[found][0]);
  }
  for (let i = 0; i < 12; i++) {
    const cols = EDGE_FACELET[i].map((f) => s[f]);
    let found = -1;
    for (let j = 0; j < 12; j++) {
      const ec = EDGE_COLOR[j];
      if ((ec[0] === cols[0] && ec[1] === cols[1]) || (ec[0] === cols[1] && ec[1] === cols[0])) { found = j; break; }
    }
    if (found < 0) throw new Error("bad edge at " + i);
    ep[i] = found;
    eo[i] = cols[0] === EDGE_COLOR[found][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}
function applyMovesToState(st: CubeState, moves: number[]): CubeState {
  let { cp, ep } = st;
  for (const m of moves) {
    const ncp = new Array(8), nep = new Array(12);
    for (let i = 0; i < 8; i++) ncp[cPosMap[m][i]] = cp[i];
    for (let i = 0; i < 12; i++) nep[ePosMap[m][i]] = ep[i];
    cp = ncp; ep = nep;
  }
  return { cp, co: st.co, ep, eo: st.eo };
}

// ---------------------------------------------------------------- search
const FACE_NAME = ["U", "R", "F", "D", "L", "B"];
function moveName(m: number): string {
  const face = Math.floor(m / 3), power = (m % 3) + 1;
  return FACE_NAME[face] + (power === 2 ? "2" : power === 3 ? "'" : "");
}
const INF = 1e9;
let solBuf: number[] = [];

let dfs1Nodes = 0;
function dfs1(tw: number, fl: number, sl: number, g: number, bound: number, prevAxis: number, prevSide: number): number {
  dfs1Nodes++;
  const h = Math.max(pruneST[sl * 2187 + tw], pruneSF[sl * 2048 + fl]);
  if (h === 0) return -1;
  const f = g + h;
  if (f > bound) return f;
  let minNext = INF;
  for (let face = 0; face < 6; face++) {
    const axis = FACE_AXIS[face], side = FACE_SIDE[face];
    if (axis === prevAxis && side <= prevSide) continue;
    for (let power = 0; power < 3; power++) {
      const m = face * 3 + power;
      solBuf.push(m);
      const r = dfs1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], g + 1, bound, axis, side);
      if (r === -1) return -1;
      solBuf.pop();
      if (r < minNext) minNext = r;
    }
  }
  return minNext;
}
function phase1(tw: number, fl: number, sl: number): number[] {
  solBuf = [];
  let bound = Math.max(pruneST[sl * 2187 + tw], pruneSF[sl * 2048 + fl]);
  for (;;) {
    dfs1Nodes = 0;
    const r = dfs1(tw, fl, sl, 0, bound, -1, -1);
    if (process.env.SOLVER_DEBUG) console.error("phase1 bound", bound, "->", r, "nodes", dfs1Nodes);
    if (r === -1) return solBuf.slice();
    bound = r;
  }
}
// Enumerate phase-1 solutions of exactly `depth` moves; cb returns false to stop.
let enumNodes = 0;
let ENUM_NODE_CAP = 40000000;
function enum1(tw: number, fl: number, sl: number, depth: number, prevAxis: number, prevSide: number, cb: (moves: number[]) => boolean): boolean {
  if (++enumNodes > ENUM_NODE_CAP) return false;
  const h = Math.max(pruneST[sl * 2187 + tw], pruneSF[sl * 2048 + fl]);
  if (h === 0) return cb(solBuf);
  if (h > depth) return true;
  for (let face = 0; face < 6; face++) {
    const axis = FACE_AXIS[face], side = FACE_SIDE[face];
    if (axis === prevAxis && side <= prevSide) continue;
    for (let power = 0; power < 3; power++) {
      const m = face * 3 + power;
      solBuf.push(m);
      const cont = enum1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth - 1, axis, side, cb);
      solBuf.pop();
      if (!cont) return false;
    }
  }
  return true;
}

let p2Buf: number[] = [];
let dfs2Nodes = 0;
let dfs2NodeLimit = Infinity;
let dfs2Abort = false;
function dfs2(cperm: number, eperm: number, sperm: number, g: number, bound: number, prevAxis: number, prevSide: number): number {
  if (++dfs2Nodes > dfs2NodeLimit) { dfs2Abort = true; return INF; }
  const h = Math.max(pruneCP[sperm * 40320 + cperm], pruneEP[sperm * 40320 + eperm]);
  if (h === 0) return -1;
  const f = g + h;
  if (f > bound) return f;
  let minNext = INF;
  for (const m of PHASE2_MOVES) {
    const face = Math.floor(m / 3);
    const axis = FACE_AXIS[face], side = FACE_SIDE[face];
    if (axis === prevAxis && side <= prevSide) continue;
    p2Buf.push(m);
    const r = dfs2(permMoves.cp[cperm * 18 + m], permMoves.ep[eperm * 18 + m], permMoves.sp[sperm * 18 + m], g + 1, bound, axis, side);
    if (r === -1) return -1;
    p2Buf.pop();
    if (r < minNext) minNext = r;
  }
  return minNext;
}
// Phase-2 solution with length <= cap, or null. Optimal if cap is large.
function phase2(cperm: number, eperm: number, sperm: number, cap: number, nodeLimit: number = Infinity): number[] | null {
  const h0 = Math.max(pruneCP[sperm * 40320 + cperm], pruneEP[sperm * 40320 + eperm]);
  if (h0 > cap) return null;
  p2Buf = [];
  dfs2Nodes = 0; dfs2NodeLimit = nodeLimit; dfs2Abort = false;
  let bound = h0;
  for (;;) {
    const r = dfs2(cperm, eperm, sperm, 0, bound, -1, -1);
    if (dfs2Abort) return null;
    if (r === -1) return p2Buf.slice();
    if (r > cap) return null;
    bound = r;
  }
}
function phase2Coords(st: CubeState): number[] {
  const cperm = permRank(st.cp);
  const eperm = permRank(st.ep.slice(0, 8));
  const sperm = permRank(st.ep.slice(8, 12).map((v) => v - 8));
  return [cperm, eperm, sperm];
}

function solveCube(facelets: string): string {
  const st = parseCube(facelets);
  const tw = twistEncode(st.co), fl = flipEncode(st.eo), sl = sliceRank(st.ep);
  if (process.env.SOLVER_DEBUG) console.error("coords tw", tw, "fl", fl, "sl", sl, "h0", Math.max(pruneST[sl * 2187 + tw], pruneSF[sl * 2048 + fl]));
  const first = phase1(tw, fl, sl); lap("phase1 len=" + first.length);
  const stAfter = applyMovesToState(st, first);
  const [cp0, ep0, sp0] = phase2Coords(stAfter);
  const firstP2 = phase2(cp0, ep0, sp0, INF);
  if (!firstP2) throw new Error("phase2 failed");
  lap("phase2 len=" + (firstP2 ? firstP2.length : -1));
  let best: number[] = first.concat(firstP2);
  // Improvement pass: enumerate other phase-1 solutions (same depth, then
  // deeper) and keep any whose total beats the incumbent. Deterministic caps.
  let attempts = 0;
  const MAX_ATTEMPTS = 2000;
  enumNodes = 0;
  for (let d = first.length; d < best.length && attempts < MAX_ATTEMPTS; d++) {
    let stop = false;
    solBuf = [];
    enum1(tw, fl, sl, d, -1, -1, (moves) => {
      if (attempts >= MAX_ATTEMPTS) return false;
      attempts++;
      const cand = moves.slice();
      if (cand.length >= best.length) return true;
      const after = applyMovesToState(st, cand);
      const [a, b, c] = phase2Coords(after);
      const h2 = Math.max(pruneCP[c * 40320 + a], pruneEP[c * 40320 + b]);
      if (cand.length + h2 >= best.length) return true;
      const p2 = phase2(a, b, c, best.length - cand.length - 1, 1000000);
      if (p2 && cand.length + p2.length < best.length) {
        best = cand.concat(p2);
        if (best.length <= d + h2) { /* can't beat this depth further */ }
      }
      return true;
    });
    if (stop) break;
  }
  lap("improved total=" + best.length);
  return best.map(moveName).join(" ");
}


// ---------------------------------------------------------------- IO
function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  for (const id of readdirSync(I).sort()) {
    const text = readFileSync(join(I, id, "cube.txt"), "utf8");
    const m = text.match(/[URFDLB]{54}/);
    if (!m) {
      console.error(`no 54-letter facelet string in ${id}/cube.txt`);
      process.exit(1);
    }
    const solution = solveCube(m[0]);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, "solution.txt"), solution + "\n");
  }
}
main();
