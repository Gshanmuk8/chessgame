/**
 * Runtime attack computation on the 32-bit pair representation.
 *
 * Sliders use the classical ray approach: take the precomputed edge-to-edge
 * ray, find the first blocker with a bitscan (forward for positive
 * directions, backward for negative), and clear everything behind it with a
 * second ray lookup. Roughly 6 int ops + 2 table reads per direction and
 * fully allocation-free.
 *
 * This is deliberately *not* magic bitboards: on the pair representation a
 * 64-bit magic multiply needs a four-`Math.imul` carry chain per lookup, or
 * offline-searched 32-bit xor-fold magics. Classical rays are ~30% slower on
 * slider-heavy positions but trivial to audit, and the swap is isolated
 * behind `rookAttacks`/`bishopAttacks` should profiling justify it later.
 *
 * ## The `ATT` scratch register
 *
 * JavaScript cannot return two values without allocating, so slider attack
 * functions write their (lo, hi) result into the module-level `ATT` buffer.
 * Contract: **consume `ATT` immediately** — any later call to a function in
 * this module may overwrite it. Functions here never call each other while
 * a caller's result is still pending.
 */

import { Position, BB_ALL } from '../board/position.ts';
import {
  KING_HI,
  KING_LO,
  KNIGHT_HI,
  KNIGHT_LO,
  PAWN_ATT_HI,
  PAWN_ATT_LO,
  RAY_HI,
  RAY_LO,
} from '../board/tables.ts';
import { type Color, PieceType } from '../core/types.ts';
import type { Square } from '../core/square.ts';
import { type Bitboard } from '../board/bitboard.ts';
import { hiOf, loOf, toBigint } from '../board/bits.ts';

/** Scratch output register of `rookAttacks`/`bishopAttacks`: [lo, hi]. */
export const ATT = new Int32Array(2);

/**
 * Attacks along one positive ray direction (N, NE, E, NW — dirs 0–3): the
 * first blocker is the ray's least significant set bit.
 */
function positiveRay(dir: number, sq: Square, occLo: number, occHi: number): void {
  const idx = dir * 64 + sq;
  let lo = RAY_LO[idx]!;
  let hi = RAY_HI[idx]!;
  const bLo = lo & occLo;
  const bHi = hi & occHi;
  if ((bLo | bHi) !== 0) {
    const blocker = bLo !== 0 ? 31 - Math.clz32(bLo & -bLo) : 63 - Math.clz32(bHi & -bHi);
    const bIdx = dir * 64 + blocker;
    lo ^= RAY_LO[bIdx]!;
    hi ^= RAY_HI[bIdx]!;
  }
  ATT[0] = ATT[0]! | lo;
  ATT[1] = ATT[1]! | hi;
}

/**
 * Attacks along one negative ray direction (S, SW, W, SE — dirs 4–7): the
 * first blocker is the ray's most significant set bit.
 */
function negativeRay(dir: number, sq: Square, occLo: number, occHi: number): void {
  const idx = dir * 64 + sq;
  let lo = RAY_LO[idx]!;
  let hi = RAY_HI[idx]!;
  const bLo = lo & occLo;
  const bHi = hi & occHi;
  if ((bLo | bHi) !== 0) {
    const blocker = bHi !== 0 ? 63 - Math.clz32(bHi) : 31 - Math.clz32(bLo);
    const bIdx = dir * 64 + blocker;
    lo ^= RAY_LO[bIdx]!;
    hi ^= RAY_HI[bIdx]!;
  }
  ATT[0] = ATT[0]! | lo;
  ATT[1] = ATT[1]! | hi;
}

/** Rook attacks from `sq` with the given occupancy, into {@link ATT}. */
export function rookAttacks(sq: Square, occLo: number, occHi: number): void {
  ATT[0] = 0;
  ATT[1] = 0;
  positiveRay(0, sq, occLo, occHi); // N
  positiveRay(2, sq, occLo, occHi); // E
  negativeRay(4, sq, occLo, occHi); // S
  negativeRay(6, sq, occLo, occHi); // W
}

/** Bishop attacks from `sq` with the given occupancy, into {@link ATT}. */
export function bishopAttacks(sq: Square, occLo: number, occHi: number): void {
  ATT[0] = 0;
  ATT[1] = 0;
  positiveRay(1, sq, occLo, occHi); // NE
  positiveRay(3, sq, occLo, occHi); // NW
  negativeRay(5, sq, occLo, occHi); // SW
  negativeRay(7, sq, occLo, occHi); // SE
}

/**
 * Is `sq` attacked by any piece of color `by`, given occupancy (occLo, occHi)?
 * The occupancy is passed explicitly so callers can query hypothetical
 * boards (e.g. king-move legality with the king removed). Early-exits in
 * cheapest-first order.
 */
export function isSquareAttackedOcc(
  pos: Position,
  sq: Square,
  by: Color,
  occLo: number,
  occHi: number,
): boolean {
  const bbLo = pos.bbLo;
  const bbHi = pos.bbHi;

  // Pawns: squares from which a `by`-pawn attacks `sq` form the pawn-attack
  // pattern of the *opposite* color from `sq`.
  const pawnIdx = (by ^ 1) * 64 + sq;
  const pawn = by * 6; // makePiece(by, Pawn)
  if (
    ((PAWN_ATT_LO[pawnIdx]! & bbLo[pawn]!) | (PAWN_ATT_HI[pawnIdx]! & bbHi[pawn]!)) !== 0
  ) {
    return true;
  }

  const knight = pawn + PieceType.Knight;
  if (((KNIGHT_LO[sq]! & bbLo[knight]!) | (KNIGHT_HI[sq]! & bbHi[knight]!)) !== 0) return true;

  const king = pawn + PieceType.King;
  if (((KING_LO[sq]! & bbLo[king]!) | (KING_HI[sq]! & bbHi[king]!)) !== 0) return true;

  const rook = pawn + PieceType.Rook;
  const bishop = pawn + PieceType.Bishop;
  const queen = pawn + PieceType.Queen;

  rookAttacks(sq, occLo, occHi);
  if (
    ((ATT[0]! & (bbLo[rook]! | bbLo[queen]!)) | (ATT[1]! & (bbHi[rook]! | bbHi[queen]!))) !== 0
  ) {
    return true;
  }

  bishopAttacks(sq, occLo, occHi);
  return (
    ((ATT[0]! & (bbLo[bishop]! | bbLo[queen]!)) |
      (ATT[1]! & (bbHi[bishop]! | bbHi[queen]!))) !==
    0
  );
}

/** Is `sq` attacked by any piece of color `by` in the current position? */
export function isSquareAttacked(pos: Position, sq: Square, by: Color): boolean {
  return isSquareAttackedOcc(pos, sq, by, pos.bbLo[BB_ALL]!, pos.bbHi[BB_ALL]!);
}

/** Is the side to move currently in check? */
export function inCheck(pos: Position): boolean {
  const us = pos.sideToMove;
  return isSquareAttacked(pos, pos.kingSquare(us), (us ^ 1) as Color);
}

// ---------------------------------------------------------------------------
// Cold bigint wrappers — expose the *fast path* to tests and tooling.
// ---------------------------------------------------------------------------

/** Rook attacks as a `bigint` (cold: allocates; exercises the fast path). */
export function rookAttacksBB(sq: Square, occupied: Bitboard): Bitboard {
  rookAttacks(sq, loOf(occupied), hiOf(occupied));
  return toBigint(ATT[0]!, ATT[1]!);
}

/** Bishop attacks as a `bigint` (cold: allocates; exercises the fast path). */
export function bishopAttacksBB(sq: Square, occupied: Bitboard): Bitboard {
  bishopAttacks(sq, loOf(occupied), hiOf(occupied));
  return toBigint(ATT[0]!, ATT[1]!);
}

/** Queen attacks as a `bigint` (cold). */
export function queenAttacksBB(sq: Square, occupied: Bitboard): Bitboard {
  return rookAttacksBB(sq, occupied) | bishopAttacksBB(sq, occupied);
}
