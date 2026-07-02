/**
 * Bitboard primitives.
 *
 * A bitboard is a 64-bit set of squares held in a `bigint`, bit `n` = square
 * `n` (LERF mapping, see `core/square.ts`). JavaScript `bigint`s are
 * arbitrary-precision, which has two consequences this module hides from the
 * rest of the engine:
 *
 * - Left shifts can carry bits past bit 63, so every north/east-shifting
 *   operation masks the result back to 64 bits with {@link FULL_BB}.
 * - Bit-scan and popcount have no native 64-bit instruction, so they are
 *   implemented by splitting into two 32-bit `number` halves and using
 *   `Math.clz32` / SWAR popcount, which is substantially faster than looping
 *   over `bigint` bits.
 *
 * All functions are pure; bitboards are immutable values.
 */

import { makeSquare, type Square } from '../core/square.ts';
import { popCount32 } from './bits.ts';

export type Bitboard = bigint;

export const EMPTY_BB: Bitboard = 0n;
export const FULL_BB: Bitboard = 0xffff_ffff_ffff_ffffn;

const LOW_32 = 0xffff_ffffn;

/** Single-bit boards indexed by square: `SQUARE_BB[sq] === 1n << sq`. */
export const SQUARE_BB: readonly Bitboard[] = buildSquareBBs();

function buildSquareBBs(): Bitboard[] {
  const boards: Bitboard[] = [];
  for (let sq = 0; sq < 64; sq++) boards.push(1n << BigInt(sq));
  return boards;
}

/** File masks indexed by file: `FILE_BB[0]` is the a-file. */
export const FILE_BB: readonly Bitboard[] = buildFileBBs();

function buildFileBBs(): Bitboard[] {
  const boards: Bitboard[] = [];
  for (let file = 0; file < 8; file++) boards.push(0x0101_0101_0101_0101n << BigInt(file));
  return boards;
}

/** Rank masks indexed by rank: `RANK_BB[0]` is the first rank. */
export const RANK_BB: readonly Bitboard[] = buildRankBBs();

function buildRankBBs(): Bitboard[] {
  const boards: Bitboard[] = [];
  for (let rank = 0; rank < 8; rank++) boards.push(0xffn << BigInt(8 * rank));
  return boards;
}

const NOT_FILE_A = FULL_BB ^ FILE_BB[0]!;
const NOT_FILE_H = FULL_BB ^ FILE_BB[7]!;

export function isSet(bb: Bitboard, square: Square): boolean {
  return (bb & SQUARE_BB[square]!) !== EMPTY_BB;
}

export function setBit(bb: Bitboard, square: Square): Bitboard {
  return bb | SQUARE_BB[square]!;
}

export function clearBit(bb: Bitboard, square: Square): Bitboard {
  return bb & ~SQUARE_BB[square]!;
}

/** Number of set bits. */
export function popCount(bb: Bitboard): number {
  return popCount32(Number(bb & LOW_32)) + popCount32(Number((bb >> 32n) & LOW_32));
}

/**
 * Index of the least significant set bit.
 * Precondition: `bb !== EMPTY_BB` (unchecked — this is the hottest primitive
 * in the engine; callers guard with their loop condition).
 */
export function lsb(bb: Bitboard): Square {
  const lo = Number(bb & LOW_32);
  if (lo !== 0) return 31 - Math.clz32(lo & -lo);
  const hi = Number((bb >> 32n) & LOW_32);
  return 63 - Math.clz32(hi & -hi);
}

/**
 * Index of the most significant set bit.
 * Precondition: `bb !== EMPTY_BB` (unchecked, see {@link lsb}).
 */
export function msb(bb: Bitboard): Square {
  const hi = Number((bb >> 32n) & LOW_32);
  if (hi !== 0) return 63 - Math.clz32(hi);
  return 31 - Math.clz32(Number(bb & LOW_32));
}

/** True if two or more bits are set. */
export function moreThanOne(bb: Bitboard): boolean {
  return (bb & (bb - 1n)) !== EMPTY_BB;
}

/**
 * All set squares in ascending order. Allocates — intended for tests, UI and
 * setup code, not for the search loop (which iterates inline with
 * `while (bb) { lsb; bb &= bb - 1n }`).
 */
export function squaresOf(bb: Bitboard): Square[] {
  const squares: Square[] = [];
  while (bb !== EMPTY_BB) {
    squares.push(lsb(bb));
    bb &= bb - 1n;
  }
  return squares;
}

export function shiftNorth(bb: Bitboard): Bitboard {
  return (bb << 8n) & FULL_BB;
}

export function shiftSouth(bb: Bitboard): Bitboard {
  return bb >> 8n;
}

export function shiftEast(bb: Bitboard): Bitboard {
  return (bb << 1n) & NOT_FILE_A & FULL_BB;
}

export function shiftWest(bb: Bitboard): Bitboard {
  return (bb >> 1n) & NOT_FILE_H;
}

export function shiftNorthEast(bb: Bitboard): Bitboard {
  return (bb << 9n) & NOT_FILE_A & FULL_BB;
}

export function shiftNorthWest(bb: Bitboard): Bitboard {
  return (bb << 7n) & NOT_FILE_H & FULL_BB;
}

export function shiftSouthEast(bb: Bitboard): Bitboard {
  return (bb >> 7n) & NOT_FILE_A;
}

export function shiftSouthWest(bb: Bitboard): Bitboard {
  return (bb >> 9n) & NOT_FILE_H;
}

/** ASCII diagram (rank 8 at the top) for debugging and error messages. */
export function bbToString(bb: Bitboard): string {
  const lines: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let line = `${rank + 1} `;
    for (let file = 0; file < 8; file++) {
      line += isSet(bb, makeSquare(file, rank)) ? ' X' : ' .';
    }
    lines.push(line);
  }
  lines.push('   a b c d e f g h');
  return lines.join('\n');
}
