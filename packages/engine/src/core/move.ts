/**
 * Move encoding.
 *
 * A move is a single 16-bit integer — never an object — so move lists can
 * live in preallocated `Int16Array`s and the search loop allocates nothing:
 *
 * ```
 * bits  0–5   from square
 * bits  6–11  to square
 * bits 12–15  flag
 * ```
 *
 * The flag uses the classic layout where bit 14 (flag & 4) means "capture"
 * and bit 15 (flag & 8) means "promotion", so both tests are single AND
 * operations and the promotion piece is `Knight + (flag & 3)`.
 */

import { PieceType } from './types.ts';
import { squareName, type Square } from './square.ts';

export type Move = number;

/**
 * Sentinel for "no move" (empty TT slot, missing killer, …). Encodes as
 * a1→a1 quiet, which can never be a legal move.
 */
export const NO_MOVE: Move = 0;

export const MoveFlag = {
  Quiet: 0,
  DoublePawnPush: 1,
  KingCastle: 2,
  QueenCastle: 3,
  Capture: 4,
  EnPassant: 5,
  KnightPromotion: 8,
  BishopPromotion: 9,
  RookPromotion: 10,
  QueenPromotion: 11,
  KnightPromotionCapture: 12,
  BishopPromotionCapture: 13,
  RookPromotionCapture: 14,
  QueenPromotionCapture: 15,
} as const;
export type MoveFlag = (typeof MoveFlag)[keyof typeof MoveFlag];

export function makeMove(from: Square, to: Square, flag: MoveFlag = MoveFlag.Quiet): Move {
  return from | (to << 6) | (flag << 12);
}

export function moveFrom(move: Move): Square {
  return move & 63;
}

export function moveTo(move: Move): Square {
  return (move >> 6) & 63;
}

export function moveFlagOf(move: Move): MoveFlag {
  return ((move >> 12) & 15) as MoveFlag;
}

/** True for plain captures, en passant, and promotion-captures. */
export function isCapture(move: Move): boolean {
  return (move & (MoveFlag.Capture << 12)) !== 0;
}

export function isPromotion(move: Move): boolean {
  return (move & (MoveFlag.KnightPromotion << 12)) !== 0;
}

export function isEnPassant(move: Move): boolean {
  return moveFlagOf(move) === MoveFlag.EnPassant;
}

export function isCastle(move: Move): boolean {
  const flag = moveFlagOf(move);
  return flag === MoveFlag.KingCastle || flag === MoveFlag.QueenCastle;
}

/**
 * The piece type this move promotes to.
 * Precondition: `isPromotion(move)`.
 */
export function promotionPieceType(move: Move): PieceType {
  return (PieceType.Knight + (moveFlagOf(move) & 3)) as PieceType;
}

const PROMOTION_CHARS = 'nbrq';

/** Long algebraic (UCI) notation, e.g. `e2e4`, `e7e8q`. */
export function moveToUci(move: Move): string {
  let uci = squareName(moveFrom(move)) + squareName(moveTo(move));
  if (isPromotion(move)) uci += PROMOTION_CHARS.charAt(moveFlagOf(move) & 3);
  return uci;
}
