/**
 * Precomputed attack and geometry tables.
 *
 * Everything here is *built* with the readable `bigint` reference library —
 * ordinary loops over files, ranks and directions whose correctness is easy
 * to audit — then *stored* as `Int32Array` lo/hi pairs for the zero-allocation
 * runtime layer. Build cost is a few milliseconds at module load; the tables
 * total ~400 KB.
 *
 * Pair tables come in `_LO`/`_HI` twins and are indexed identically:
 * - `KNIGHT_*[sq]`, `KING_*[sq]` — leaper attacks from a square.
 * - `PAWN_ATT_*[color * 64 + sq]` — squares a pawn of `color` on `sq` attacks.
 * - `RAY_*[dir * 64 + sq]` — squares from `sq` (exclusive) to the board edge.
 * - `PSEUDO_ROOK_*` / `PSEUDO_BISHOP_*[sq]` — slider attacks on an empty board.
 * - `BETWEEN_*[from * 64 + to]` — squares strictly between two aligned
 *   squares (empty when not aligned or adjacent).
 * - `LINE_*[from * 64 + to]` — the full line through two aligned squares,
 *   both endpoints included, edge to edge (empty when not aligned).
 *
 * Bigint getters (`rayBB`, `betweenBB`, …) expose the same data for tests,
 * table-driven tooling and future cold-path callers.
 */

import {
  type Bitboard,
  EMPTY_BB,
  SQUARE_BB,
  shiftNorthEast,
  shiftNorthWest,
  shiftSouthEast,
  shiftSouthWest,
} from './bitboard.ts';
import { hiOf, loOf } from './bits.ts';
import { Color } from '../core/types.ts';
import { fileOf, makeSquare, rankOf, type Square } from '../core/square.ts';

/**
 * Ray directions. Positive directions (increasing square index) find the
 * first blocker with a forward scan (lsb); negative directions with a
 * backward scan (msb).
 */
export const Dir = {
  North: 0,
  NorthEast: 1,
  East: 2,
  NorthWest: 3,
  South: 4,
  SouthWest: 5,
  West: 6,
  SouthEast: 7,
} as const;
export type Dir = (typeof Dir)[keyof typeof Dir];

/** (file delta, rank delta) per direction, indexed by {@link Dir}. */
const DIR_DELTAS: readonly [number, number][] = [
  [0, 1], // N
  [1, 1], // NE
  [1, 0], // E
  [-1, 1], // NW
  [0, -1], // S
  [-1, -1], // SW
  [-1, 0], // W
  [1, -1], // SE
];

const ROOK_DIRS: readonly Dir[] = [Dir.North, Dir.East, Dir.South, Dir.West];
const BISHOP_DIRS: readonly Dir[] = [Dir.NorthEast, Dir.NorthWest, Dir.SouthWest, Dir.SouthEast];

// ---------------------------------------------------------------------------
// bigint builders (the specification)
// ---------------------------------------------------------------------------

function rayFrom(sq: Square, dir: Dir): Bitboard {
  const [df, dr] = DIR_DELTAS[dir]!;
  let bb = EMPTY_BB;
  let file = fileOf(sq) + df;
  let rank = rankOf(sq) + dr;
  while (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
    bb |= SQUARE_BB[makeSquare(file, rank)]!;
    file += df;
    rank += dr;
  }
  return bb;
}

function leaperAttacks(sq: Square, deltas: readonly [number, number][]): Bitboard {
  let bb = EMPTY_BB;
  for (const [df, dr] of deltas) {
    const file = fileOf(sq) + df;
    const rank = rankOf(sq) + dr;
    if (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
      bb |= SQUARE_BB[makeSquare(file, rank)]!;
    }
  }
  return bb;
}

const KNIGHT_DELTAS: readonly [number, number][] = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];
const KING_DELTAS: readonly [number, number][] = [
  [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1],
];

function pawnAttacksFrom(color: Color, sq: Square): Bitboard {
  const bb = SQUARE_BB[sq]!;
  return color === Color.White
    ? shiftNorthEast(bb) | shiftNorthWest(bb)
    : shiftSouthEast(bb) | shiftSouthWest(bb);
}

function dirBetween(from: Square, to: Square): Dir | null {
  const df = Math.sign(fileOf(to) - fileOf(from));
  const dr = Math.sign(rankOf(to) - rankOf(from));
  const fd = Math.abs(fileOf(to) - fileOf(from));
  const rd = Math.abs(rankOf(to) - rankOf(from));
  if (from === to || (fd !== 0 && rd !== 0 && fd !== rd)) return null;
  for (let dir = 0; dir < 8; dir++) {
    const [ddf, ddr] = DIR_DELTAS[dir]!;
    if (ddf === df && ddr === dr) return dir as Dir;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Table construction
// ---------------------------------------------------------------------------

const RAY_BB: Bitboard[] = [];
for (let dir = 0; dir < 8; dir++) {
  for (let sq = 0; sq < 64; sq++) RAY_BB.push(rayFrom(sq, dir as Dir));
}

const KNIGHT_BB: Bitboard[] = [];
const KING_BB: Bitboard[] = [];
const PSEUDO_ROOK_BB: Bitboard[] = [];
const PSEUDO_BISHOP_BB: Bitboard[] = [];
for (let sq = 0; sq < 64; sq++) {
  KNIGHT_BB.push(leaperAttacks(sq, KNIGHT_DELTAS));
  KING_BB.push(leaperAttacks(sq, KING_DELTAS));
  let rook = EMPTY_BB;
  for (const dir of ROOK_DIRS) rook |= RAY_BB[dir * 64 + sq]!;
  PSEUDO_ROOK_BB.push(rook);
  let bishop = EMPTY_BB;
  for (const dir of BISHOP_DIRS) bishop |= RAY_BB[dir * 64 + sq]!;
  PSEUDO_BISHOP_BB.push(bishop);
}

const PAWN_ATT_BB: Bitboard[] = [];
for (const color of [Color.White, Color.Black]) {
  for (let sq = 0; sq < 64; sq++) PAWN_ATT_BB.push(pawnAttacksFrom(color, sq));
}

const BETWEEN_BB: Bitboard[] = new Array<Bitboard>(64 * 64).fill(EMPTY_BB);
const LINE_BB: Bitboard[] = new Array<Bitboard>(64 * 64).fill(EMPTY_BB);
for (let from = 0; from < 64; from++) {
  for (let to = 0; to < 64; to++) {
    const dir = dirBetween(from, to);
    if (dir === null) continue;
    const opposite = ((dir + 4) & 7) as Dir;
    BETWEEN_BB[from * 64 + to] = RAY_BB[dir * 64 + from]! & RAY_BB[opposite * 64 + to]!;
    LINE_BB[from * 64 + to] =
      RAY_BB[dir * 64 + from]! |
      RAY_BB[opposite * 64 + from]! |
      SQUARE_BB[from]! |
      SQUARE_BB[to]!;
  }
}

function toPair(boards: readonly Bitboard[]): [Int32Array, Int32Array] {
  const lo = new Int32Array(boards.length);
  const hi = new Int32Array(boards.length);
  for (let i = 0; i < boards.length; i++) {
    lo[i] = loOf(boards[i]!);
    hi[i] = hiOf(boards[i]!);
  }
  return [lo, hi];
}

export const [RAY_LO, RAY_HI] = toPair(RAY_BB);
export const [KNIGHT_LO, KNIGHT_HI] = toPair(KNIGHT_BB);
export const [KING_LO, KING_HI] = toPair(KING_BB);
export const [PSEUDO_ROOK_LO, PSEUDO_ROOK_HI] = toPair(PSEUDO_ROOK_BB);
export const [PSEUDO_BISHOP_LO, PSEUDO_BISHOP_HI] = toPair(PSEUDO_BISHOP_BB);
export const [PAWN_ATT_LO, PAWN_ATT_HI] = toPair(PAWN_ATT_BB);
export const [BETWEEN_LO, BETWEEN_HI] = toPair(BETWEEN_BB);
export const [LINE_LO, LINE_HI] = toPair(LINE_BB);

// ---------------------------------------------------------------------------
// Cold bigint accessors (tests, tooling, future evaluation terms)
// ---------------------------------------------------------------------------

export function rayBB(dir: Dir, sq: Square): Bitboard {
  return RAY_BB[dir * 64 + sq]!;
}

export function knightAttacksBB(sq: Square): Bitboard {
  return KNIGHT_BB[sq]!;
}

export function kingAttacksBB(sq: Square): Bitboard {
  return KING_BB[sq]!;
}

export function pawnAttacksBB(color: Color, sq: Square): Bitboard {
  return PAWN_ATT_BB[color * 64 + sq]!;
}

export function betweenBB(from: Square, to: Square): Bitboard {
  return BETWEEN_BB[from * 64 + to]!;
}

export function lineBB(from: Square, to: Square): Bitboard {
  return LINE_BB[from * 64 + to]!;
}
