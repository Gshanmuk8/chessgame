/**
 * 32-bit integer primitives for the engine's hot representation.
 *
 * The runtime representation of a 64-bit bitboard is a pair of 32-bit
 * `number` halves (`lo` = squares 0–31, `hi` = squares 32–63). Unlike
 * `bigint`, int32 arithmetic never allocates: values stay in registers /
 * SMIs, which is what makes multi-million-nps move generation possible in
 * JavaScript. The `bigint` library in `bitboard.ts` remains the readable
 * reference layer for setup, tests and table building; these helpers are the
 * only bridge between the two worlds.
 *
 * Conventions used throughout the hot layer:
 * - halves are treated as signed int32 (the natural result of JS bitwise
 *   ops); only `===`/`!==`/bitwise operators are applied to them, never
 *   `<`/`>` comparisons, so signedness cannot cause bugs;
 * - a square `sq` lives in the lo half when `sq < 32`, at bit `sq & 31`.
 */

import type { Bitboard } from './bitboard.ts';
import type { Square } from '../core/square.ts';

/** Population count of one 32-bit half (SWAR). */
export function popCount32(v: number): number {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  v = (v + (v >>> 4)) & 0x0f0f0f0f;
  return Math.imul(v, 0x01010101) >>> 24;
}

/**
 * Count of trailing zeros = index of the least significant set bit.
 * Precondition: `v !== 0` (hot path, unchecked).
 */
export function ctz32(v: number): number {
  return 31 - Math.clz32(v & -v);
}

/** Lo half of a single-square mask, indexed by square (0 when sq >= 32). */
export const SQ_LO: Readonly<Int32Array> = buildSquareMasks(true);
/** Hi half of a single-square mask, indexed by square (0 when sq < 32). */
export const SQ_HI: Readonly<Int32Array> = buildSquareMasks(false);

function buildSquareMasks(low: boolean): Int32Array {
  const masks = new Int32Array(64);
  for (let sq = 0; sq < 64; sq++) {
    if (low === sq < 32) masks[sq] = 1 << (sq & 31);
  }
  return masks;
}

/** True if `sq` is set in the pair (lo, hi). */
export function pairHas(lo: number, hi: number, sq: Square): boolean {
  return ((sq < 32 ? lo : hi) & (1 << (sq & 31))) !== 0;
}

/** Index of the least significant set bit of the pair. Precondition: non-empty. */
export function pairLsb(lo: number, hi: number): Square {
  return lo !== 0 ? 31 - Math.clz32(lo & -lo) : 63 - Math.clz32(hi & -hi);
}

/** Population count of the pair. */
export function pairCount(lo: number, hi: number): number {
  return popCount32(lo) + popCount32(hi);
}

/** Lo half of a `bigint` bitboard, as int32. */
export function loOf(bb: Bitboard): number {
  return Number(bb & 0xffff_ffffn) | 0;
}

/** Hi half of a `bigint` bitboard, as int32. */
export function hiOf(bb: Bitboard): number {
  return Number((bb >> 32n) & 0xffff_ffffn) | 0;
}

/** Reassemble a `bigint` bitboard from int32 halves (cold path only). */
export function toBigint(lo: number, hi: number): Bitboard {
  return (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);
}
