/**
 * Move generation.
 *
 * `generateMoves` produces **strictly legal** moves directly (Stockfish-style)
 * rather than pseudo-legal moves filtered by make/unmake:
 *
 * 1. Build the enemy *danger map* (attacked squares with our king removed
 *    from the occupancy, so sliders x-ray through it) — king moves are
 *    `kingAttacks & ~own & ~danger`.
 * 2. Compute *checkers*. Double check: only king moves. Single check: other
 *    pieces may only capture the checker or block on the squares between.
 * 3. Compute absolutely *pinned* pieces (snipers through the king with
 *    exactly one own piece between); a pinned piece's targets are masked to
 *    the line through it and the king.
 * 4. En passant, the one case where two pieces leave a rank at once, is
 *    validated by actually making the move and testing the king — it occurs
 *    too rarely to deserve specialized pin logic.
 *
 * Legal generation costs more per call than pseudo-legal but pays for itself
 * twice: perft can bulk-count at the horizon (`return list.length`), and the
 * future search never wastes make/unmake on illegal moves.
 *
 * `generatePseudoLegal` exists solely as an *independent correctness oracle*:
 * `perftSlow` filters it with make + king-attack tests, and the test suite
 * asserts both generators agree on every perft position.
 *
 * Pawn moves are generated per-square rather than set-wise — measurably
 * slightly slower, but one shared code path for pushes, promotions and pins
 * that perft can vouch for. Set-wise pawn generation is a contained future
 * optimization.
 */

import { Position, BB_ALL, BB_WHITE, CastlingRights } from '../board/position.ts';
import { ATT, bishopAttacks, isSquareAttacked, isSquareAttackedOcc, rookAttacks } from './attacks.ts';
import {
  BETWEEN_HI,
  BETWEEN_LO,
  KING_HI,
  KING_LO,
  KNIGHT_HI,
  KNIGHT_LO,
  LINE_HI,
  LINE_LO,
  PAWN_ATT_HI,
  PAWN_ATT_LO,
  PSEUDO_BISHOP_HI,
  PSEUDO_BISHOP_LO,
  PSEUDO_ROOK_HI,
  PSEUDO_ROOK_LO,
} from '../board/tables.ts';
import { SQ_HI, SQ_LO, ctz32, pairHas, popCount32 } from '../board/bits.ts';
import { Color, Piece, PieceType } from '../core/types.ts';
import { NO_SQUARE, SQ, type Square } from '../core/square.ts';
import { MoveFlag, makeMove, type Move } from '../core/move.ts';

/**
 * A reusable, preallocated list of moves. Backed by `Uint16Array` (moves use
 * all 16 bits; a signed view would corrupt promotion flags). Capacity 256
 * comfortably exceeds the known maximum of 218 legal moves in any position.
 */
export class MoveList {
  readonly moves = new Uint16Array(256);
  length = 0;

  push(move: Move): void {
    this.moves[this.length++] = move;
  }

  get(index: number): Move {
    return this.moves[index]!;
  }

  clear(): void {
    this.length = 0;
  }

  /** Copy out as a plain array (tests / UI; allocates). */
  toArray(): Move[] {
    return Array.from(this.moves.subarray(0, this.length));
  }
}

/** Emit quiet/capture moves from `from` to every square of the target pair. */
function pushTargets(list: MoveList, board: Int8Array, from: Square, tLo: number, tHi: number): void {
  let b = tLo;
  while (b !== 0) {
    const to = 31 - Math.clz32(b & -b);
    b &= b - 1;
    list.push(makeMove(from, to, board[to] === Piece.None ? MoveFlag.Quiet : MoveFlag.Capture));
  }
  b = tHi;
  while (b !== 0) {
    const to = 63 - Math.clz32(b & -b);
    b &= b - 1;
    list.push(makeMove(from, to, board[to] === Piece.None ? MoveFlag.Quiet : MoveFlag.Capture));
  }
}

function pushPromotions(list: MoveList, from: Square, to: Square, capture: boolean): void {
  const base = capture ? MoveFlag.KnightPromotionCapture : MoveFlag.KnightPromotion;
  list.push(makeMove(from, to, base as MoveFlag));
  list.push(makeMove(from, to, (base + 1) as MoveFlag));
  list.push(makeMove(from, to, (base + 2) as MoveFlag));
  list.push(makeMove(from, to, (base + 3) as MoveFlag));
}

/**
 * Pawn moves for one pawn on `sq`, every target masked by (allowLo, allowHi)
 * — the intersection of the check-evasion mask and, if pinned, the pin line.
 */
function pawnMovesFrom(
  pos: Position,
  list: MoveList,
  us: Color,
  sq: Square,
  allowLo: number,
  allowHi: number,
): void {
  const board = pos.board;
  const up = us === Color.White ? 8 : -8;
  const startRank = us === Color.White ? 1 : 6;
  const promoRank = us === Color.White ? 7 : 0;

  // Pushes (single, double, push-promotions).
  const one = sq + up;
  if (board[one] === Piece.None) {
    if (pairHas(allowLo, allowHi, one)) {
      if (one >> 3 === promoRank) pushPromotions(list, sq, one, false);
      else list.push(makeMove(sq, one, MoveFlag.Quiet));
    }
    if (sq >> 3 === startRank) {
      const two = sq + up + up;
      if (board[two] === Piece.None && pairHas(allowLo, allowHi, two)) {
        list.push(makeMove(sq, two, MoveFlag.DoublePawnPush));
      }
    }
  }

  // Captures (including capture-promotions).
  const attIdx = us * 64 + sq;
  const themIdx = BB_WHITE + (us ^ 1);
  let capLo = PAWN_ATT_LO[attIdx]! & pos.bbLo[themIdx]! & allowLo;
  let capHi = PAWN_ATT_HI[attIdx]! & pos.bbHi[themIdx]! & allowHi;
  while (capLo !== 0) {
    const to = 31 - Math.clz32(capLo & -capLo);
    capLo &= capLo - 1;
    if (to >> 3 === promoRank) pushPromotions(list, sq, to, true);
    else list.push(makeMove(sq, to, MoveFlag.Capture));
  }
  while (capHi !== 0) {
    const to = 63 - Math.clz32(capHi & -capHi);
    capHi &= capHi - 1;
    if (to >> 3 === promoRank) pushPromotions(list, sq, to, true);
    else list.push(makeMove(sq, to, MoveFlag.Capture));
  }
}

/**
 * En-passant candidates, validated by make/unmake: ep is the only move where
 * two pieces vacate a rank simultaneously, so mask-based pin logic does not
 * cover it. Also transparently handles ep as a check evasion.
 */
function epMoves(pos: Position, list: MoveList, us: Color, kingSq: Square, validate: boolean): void {
  const ep = pos.epSquare;
  if (ep === NO_SQUARE) return;
  const them = (us ^ 1) as Color;
  const ourPawn = us * 6;
  const attIdx = them * 64 + ep;
  let candLo = PAWN_ATT_LO[attIdx]! & pos.bbLo[ourPawn]!;
  let candHi = PAWN_ATT_HI[attIdx]! & pos.bbHi[ourPawn]!;
  while ((candLo | candHi) !== 0) {
    let from: Square;
    if (candLo !== 0) {
      from = 31 - Math.clz32(candLo & -candLo);
      candLo &= candLo - 1;
    } else {
      from = 63 - Math.clz32(candHi & -candHi);
      candHi &= candHi - 1;
    }
    const move = makeMove(from, ep, MoveFlag.EnPassant);
    if (!validate) {
      list.push(move);
      continue;
    }
    pos.makeMove(move);
    const legal = !isSquareAttacked(pos, kingSq, them);
    pos.unmakeMove(move);
    if (legal) list.push(move);
  }
}

/** Castling emission shared by the legal (danger-map) and pseudo paths. */
function castlingMoves(
  pos: Position,
  list: MoveList,
  us: Color,
  dangerLo: number,
  dangerHi: number,
): void {
  const board = pos.board;
  if (us === Color.White) {
    if (
      (pos.castlingRights & CastlingRights.WhiteKingside) !== 0 &&
      board[SQ.F1] === Piece.None &&
      board[SQ.G1] === Piece.None &&
      !pairHas(dangerLo, dangerHi, SQ.F1) &&
      !pairHas(dangerLo, dangerHi, SQ.G1)
    ) {
      list.push(makeMove(SQ.E1, SQ.G1, MoveFlag.KingCastle));
    }
    if (
      (pos.castlingRights & CastlingRights.WhiteQueenside) !== 0 &&
      board[SQ.D1] === Piece.None &&
      board[SQ.C1] === Piece.None &&
      board[SQ.B1] === Piece.None &&
      !pairHas(dangerLo, dangerHi, SQ.D1) &&
      !pairHas(dangerLo, dangerHi, SQ.C1)
    ) {
      list.push(makeMove(SQ.E1, SQ.C1, MoveFlag.QueenCastle));
    }
  } else {
    if (
      (pos.castlingRights & CastlingRights.BlackKingside) !== 0 &&
      board[SQ.F8] === Piece.None &&
      board[SQ.G8] === Piece.None &&
      !pairHas(dangerLo, dangerHi, SQ.F8) &&
      !pairHas(dangerLo, dangerHi, SQ.G8)
    ) {
      list.push(makeMove(SQ.E8, SQ.G8, MoveFlag.KingCastle));
    }
    if (
      (pos.castlingRights & CastlingRights.BlackQueenside) !== 0 &&
      board[SQ.D8] === Piece.None &&
      board[SQ.C8] === Piece.None &&
      board[SQ.B8] === Piece.None &&
      !pairHas(dangerLo, dangerHi, SQ.D8) &&
      !pairHas(dangerLo, dangerHi, SQ.C8)
    ) {
      list.push(makeMove(SQ.E8, SQ.C8, MoveFlag.QueenCastle));
    }
  }
}

/** Generate all strictly legal moves for the side to move into `list`. */
export function generateMoves(pos: Position, list: MoveList): void {
  list.clear();
  const us = pos.sideToMove;
  const them = (us ^ 1) as Color;
  const bbLo = pos.bbLo;
  const bbHi = pos.bbHi;
  const board = pos.board;

  const ownLo = bbLo[BB_WHITE + us]!;
  const ownHi = bbHi[BB_WHITE + us]!;
  const occLo = bbLo[BB_ALL]!;
  const occHi = bbHi[BB_ALL]!;
  const kingSq = pos.kingSquare(us);
  const theirBase = them * 6;
  const ourBase = us * 6;

  const theirRookLikeLo = bbLo[theirBase + PieceType.Rook]! | bbLo[theirBase + PieceType.Queen]!;
  const theirRookLikeHi = bbHi[theirBase + PieceType.Rook]! | bbHi[theirBase + PieceType.Queen]!;
  const theirBishopLikeLo =
    bbLo[theirBase + PieceType.Bishop]! | bbLo[theirBase + PieceType.Queen]!;
  const theirBishopLikeHi =
    bbHi[theirBase + PieceType.Bishop]! | bbHi[theirBase + PieceType.Queen]!;

  // --- Danger map: every square the enemy attacks, x-raying our king. ------
  const noKingLo = occLo ^ SQ_LO[kingSq]!;
  const noKingHi = occHi ^ SQ_HI[kingSq]!;
  let dangerLo = 0;
  let dangerHi = 0;
  {
    let b = bbLo[theirBase]!; // pawns, lo half
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      const idx = them * 64 + sq;
      dangerLo |= PAWN_ATT_LO[idx]!;
      dangerHi |= PAWN_ATT_HI[idx]!;
    }
    b = bbHi[theirBase]!;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      const idx = them * 64 + sq;
      dangerLo |= PAWN_ATT_LO[idx]!;
      dangerHi |= PAWN_ATT_HI[idx]!;
    }
    b = bbLo[theirBase + PieceType.Knight]!;
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      dangerLo |= KNIGHT_LO[sq]!;
      dangerHi |= KNIGHT_HI[sq]!;
    }
    b = bbHi[theirBase + PieceType.Knight]!;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      dangerLo |= KNIGHT_LO[sq]!;
      dangerHi |= KNIGHT_HI[sq]!;
    }
    const theirKing = pos.kingSquare(them);
    dangerLo |= KING_LO[theirKing]!;
    dangerHi |= KING_HI[theirKing]!;

    b = theirRookLikeLo;
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      rookAttacks(sq, noKingLo, noKingHi);
      dangerLo |= ATT[0]!;
      dangerHi |= ATT[1]!;
    }
    b = theirRookLikeHi;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      rookAttacks(sq, noKingLo, noKingHi);
      dangerLo |= ATT[0]!;
      dangerHi |= ATT[1]!;
    }
    b = theirBishopLikeLo;
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      bishopAttacks(sq, noKingLo, noKingHi);
      dangerLo |= ATT[0]!;
      dangerHi |= ATT[1]!;
    }
    b = theirBishopLikeHi;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      bishopAttacks(sq, noKingLo, noKingHi);
      dangerLo |= ATT[0]!;
      dangerHi |= ATT[1]!;
    }
  }

  // --- Checkers. -----------------------------------------------------------
  let checkLo: number;
  let checkHi: number;
  {
    const pawnIdx = us * 64 + kingSq;
    checkLo = PAWN_ATT_LO[pawnIdx]! & bbLo[theirBase]!;
    checkHi = PAWN_ATT_HI[pawnIdx]! & bbHi[theirBase]!;
    checkLo |= KNIGHT_LO[kingSq]! & bbLo[theirBase + PieceType.Knight]!;
    checkHi |= KNIGHT_HI[kingSq]! & bbHi[theirBase + PieceType.Knight]!;
    rookAttacks(kingSq, occLo, occHi);
    checkLo |= ATT[0]! & theirRookLikeLo;
    checkHi |= ATT[1]! & theirRookLikeHi;
    bishopAttacks(kingSq, occLo, occHi);
    checkLo |= ATT[0]! & theirBishopLikeLo;
    checkHi |= ATT[1]! & theirBishopLikeHi;
  }
  const checkerCount = popCount32(checkLo) + popCount32(checkHi);

  // --- King moves. -----------------------------------------------------------
  pushTargets(
    list,
    board,
    kingSq,
    KING_LO[kingSq]! & ~ownLo & ~dangerLo,
    KING_HI[kingSq]! & ~ownHi & ~dangerHi,
  );

  if (checkerCount === 2) return;

  // --- Target mask: anywhere (minus own) or block/capture the checker. -----
  let targetLo: number;
  let targetHi: number;
  if (checkerCount === 1) {
    const checkerSq = checkLo !== 0 ? ctz32(checkLo) : 32 + ctz32(checkHi);
    const betweenIdx = kingSq * 64 + checkerSq;
    targetLo = (BETWEEN_LO[betweenIdx]! | checkLo) & ~ownLo;
    targetHi = (BETWEEN_HI[betweenIdx]! | checkHi) & ~ownHi;
  } else {
    targetLo = ~ownLo;
    targetHi = ~ownHi;
  }

  // --- Pinned pieces. --------------------------------------------------------
  let pinnedLo = 0;
  let pinnedHi = 0;
  {
    let sLo =
      (PSEUDO_ROOK_LO[kingSq]! & theirRookLikeLo) |
      (PSEUDO_BISHOP_LO[kingSq]! & theirBishopLikeLo);
    let sHi =
      (PSEUDO_ROOK_HI[kingSq]! & theirRookLikeHi) |
      (PSEUDO_BISHOP_HI[kingSq]! & theirBishopLikeHi);
    while ((sLo | sHi) !== 0) {
      let sniper: Square;
      if (sLo !== 0) {
        sniper = 31 - Math.clz32(sLo & -sLo);
        sLo &= sLo - 1;
      } else {
        sniper = 63 - Math.clz32(sHi & -sHi);
        sHi &= sHi - 1;
      }
      const idx = kingSq * 64 + sniper;
      const blockLo = BETWEEN_LO[idx]! & occLo;
      const blockHi = BETWEEN_HI[idx]! & occHi;
      if (popCount32(blockLo) + popCount32(blockHi) === 1) {
        pinnedLo |= blockLo & ownLo;
        pinnedHi |= blockHi & ownHi;
      }
    }
  }
  const anyPinned = (pinnedLo | pinnedHi) !== 0;

  // --- Knights (a pinned knight can never move). ----------------------------
  {
    let b = bbLo[ourBase + PieceType.Knight]! & ~pinnedLo;
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      pushTargets(list, board, sq, KNIGHT_LO[sq]! & targetLo, KNIGHT_HI[sq]! & targetHi);
    }
    b = bbHi[ourBase + PieceType.Knight]! & ~pinnedHi;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      pushTargets(list, board, sq, KNIGHT_LO[sq]! & targetLo, KNIGHT_HI[sq]! & targetHi);
    }
  }

  // --- Sliders. --------------------------------------------------------------
  {
    const ourRookLikeLo = bbLo[ourBase + PieceType.Rook]! | bbLo[ourBase + PieceType.Queen]!;
    const ourRookLikeHi = bbHi[ourBase + PieceType.Rook]! | bbHi[ourBase + PieceType.Queen]!;
    let b = ourRookLikeLo;
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      rookAttacks(sq, occLo, occHi);
      let tLo = ATT[0]! & targetLo;
      let tHi = ATT[1]! & targetHi;
      if (anyPinned && pairHas(pinnedLo, pinnedHi, sq)) {
        const lineIdx = kingSq * 64 + sq;
        tLo &= LINE_LO[lineIdx]!;
        tHi &= LINE_HI[lineIdx]!;
      }
      pushTargets(list, board, sq, tLo, tHi);
    }
    b = ourRookLikeHi;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      rookAttacks(sq, occLo, occHi);
      let tLo = ATT[0]! & targetLo;
      let tHi = ATT[1]! & targetHi;
      if (anyPinned && pairHas(pinnedLo, pinnedHi, sq)) {
        const lineIdx = kingSq * 64 + sq;
        tLo &= LINE_LO[lineIdx]!;
        tHi &= LINE_HI[lineIdx]!;
      }
      pushTargets(list, board, sq, tLo, tHi);
    }

    const ourBishopLikeLo = bbLo[ourBase + PieceType.Bishop]! | bbLo[ourBase + PieceType.Queen]!;
    const ourBishopLikeHi = bbHi[ourBase + PieceType.Bishop]! | bbHi[ourBase + PieceType.Queen]!;
    b = ourBishopLikeLo;
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      bishopAttacks(sq, occLo, occHi);
      let tLo = ATT[0]! & targetLo;
      let tHi = ATT[1]! & targetHi;
      if (anyPinned && pairHas(pinnedLo, pinnedHi, sq)) {
        const lineIdx = kingSq * 64 + sq;
        tLo &= LINE_LO[lineIdx]!;
        tHi &= LINE_HI[lineIdx]!;
      }
      pushTargets(list, board, sq, tLo, tHi);
    }
    b = ourBishopLikeHi;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      bishopAttacks(sq, occLo, occHi);
      let tLo = ATT[0]! & targetLo;
      let tHi = ATT[1]! & targetHi;
      if (anyPinned && pairHas(pinnedLo, pinnedHi, sq)) {
        const lineIdx = kingSq * 64 + sq;
        tLo &= LINE_LO[lineIdx]!;
        tHi &= LINE_HI[lineIdx]!;
      }
      pushTargets(list, board, sq, tLo, tHi);
    }
  }

  // --- Pawns. ------------------------------------------------------------------
  {
    let b = bbLo[ourBase]!;
    while (b !== 0) {
      const sq = 31 - Math.clz32(b & -b);
      b &= b - 1;
      let allowLo = targetLo;
      let allowHi = targetHi;
      if (anyPinned && pairHas(pinnedLo, pinnedHi, sq)) {
        const lineIdx = kingSq * 64 + sq;
        allowLo &= LINE_LO[lineIdx]!;
        allowHi &= LINE_HI[lineIdx]!;
      }
      pawnMovesFrom(pos, list, us, sq, allowLo, allowHi);
    }
    b = bbHi[ourBase]!;
    while (b !== 0) {
      const sq = 63 - Math.clz32(b & -b);
      b &= b - 1;
      let allowLo = targetLo;
      let allowHi = targetHi;
      if (anyPinned && pairHas(pinnedLo, pinnedHi, sq)) {
        const lineIdx = kingSq * 64 + sq;
        allowLo &= LINE_LO[lineIdx]!;
        allowHi &= LINE_HI[lineIdx]!;
      }
      pawnMovesFrom(pos, list, us, sq, allowLo, allowHi);
    }
  }

  // --- En passant (make/unmake-validated). -----------------------------------
  epMoves(pos, list, us, kingSq, true);

  // --- Castling (never legal while in check). --------------------------------
  if (checkerCount === 0) castlingMoves(pos, list, us, dangerLo, dangerHi);
}

/**
 * Generate pseudo-legal moves: piece movement, occupancy and castling path
 * rules, but no pin/check legality (except castling, whose through-check
 * rules are part of its definition, and which is skipped entirely in check).
 * Used only by `perftSlow` as an independent oracle for `generateMoves`.
 */
export function generatePseudoLegal(pos: Position, list: MoveList): void {
  list.clear();
  const us = pos.sideToMove;
  const them = (us ^ 1) as Color;
  const bbLo = pos.bbLo;
  const bbHi = pos.bbHi;
  const board = pos.board;
  const ownLo = bbLo[BB_WHITE + us]!;
  const ownHi = bbHi[BB_WHITE + us]!;
  const occLo = bbLo[BB_ALL]!;
  const occHi = bbHi[BB_ALL]!;
  const ourBase = us * 6;
  const targetLo = ~ownLo;
  const targetHi = ~ownHi;

  const kingSq = pos.kingSquare(us);
  pushTargets(list, board, kingSq, KING_LO[kingSq]! & targetLo, KING_HI[kingSq]! & targetHi);

  let b = bbLo[ourBase + PieceType.Knight]!;
  while (b !== 0) {
    const sq = 31 - Math.clz32(b & -b);
    b &= b - 1;
    pushTargets(list, board, sq, KNIGHT_LO[sq]! & targetLo, KNIGHT_HI[sq]! & targetHi);
  }
  b = bbHi[ourBase + PieceType.Knight]!;
  while (b !== 0) {
    const sq = 63 - Math.clz32(b & -b);
    b &= b - 1;
    pushTargets(list, board, sq, KNIGHT_LO[sq]! & targetLo, KNIGHT_HI[sq]! & targetHi);
  }

  const rookLikeLo = bbLo[ourBase + PieceType.Rook]! | bbLo[ourBase + PieceType.Queen]!;
  const rookLikeHi = bbHi[ourBase + PieceType.Rook]! | bbHi[ourBase + PieceType.Queen]!;
  b = rookLikeLo;
  while (b !== 0) {
    const sq = 31 - Math.clz32(b & -b);
    b &= b - 1;
    rookAttacks(sq, occLo, occHi);
    pushTargets(list, board, sq, ATT[0]! & targetLo, ATT[1]! & targetHi);
  }
  b = rookLikeHi;
  while (b !== 0) {
    const sq = 63 - Math.clz32(b & -b);
    b &= b - 1;
    rookAttacks(sq, occLo, occHi);
    pushTargets(list, board, sq, ATT[0]! & targetLo, ATT[1]! & targetHi);
  }
  const bishopLikeLo = bbLo[ourBase + PieceType.Bishop]! | bbLo[ourBase + PieceType.Queen]!;
  const bishopLikeHi = bbHi[ourBase + PieceType.Bishop]! | bbHi[ourBase + PieceType.Queen]!;
  b = bishopLikeLo;
  while (b !== 0) {
    const sq = 31 - Math.clz32(b & -b);
    b &= b - 1;
    bishopAttacks(sq, occLo, occHi);
    pushTargets(list, board, sq, ATT[0]! & targetLo, ATT[1]! & targetHi);
  }
  b = bishopLikeHi;
  while (b !== 0) {
    const sq = 63 - Math.clz32(b & -b);
    b &= b - 1;
    bishopAttacks(sq, occLo, occHi);
    pushTargets(list, board, sq, ATT[0]! & targetLo, ATT[1]! & targetHi);
  }

  const fullLo = -1;
  const fullHi = -1;
  b = bbLo[ourBase]!;
  while (b !== 0) {
    const sq = 31 - Math.clz32(b & -b);
    b &= b - 1;
    pawnMovesFrom(pos, list, us, sq, fullLo, fullHi);
  }
  b = bbHi[ourBase]!;
  while (b !== 0) {
    const sq = 63 - Math.clz32(b & -b);
    b &= b - 1;
    pawnMovesFrom(pos, list, us, sq, fullLo, fullHi);
  }

  epMoves(pos, list, us, kingSq, false);

  // Castling through-check rules are intrinsic to the move; use attack
  // queries directly (no danger map here). Skipped when in check.
  if (!isSquareAttacked(pos, kingSq, them)) {
    let dLo = 0;
    let dHi = 0;
    // Build a tiny "danger" pair covering only the four relevant path squares.
    const path =
      us === Color.White ? [SQ.F1, SQ.G1, SQ.D1, SQ.C1] : [SQ.F8, SQ.G8, SQ.D8, SQ.C8];
    for (const sq of path) {
      if (isSquareAttackedOcc(pos, sq, them, occLo, occHi)) {
        dLo |= SQ_LO[sq]!;
        dHi |= SQ_HI[sq]!;
      }
    }
    castlingMoves(pos, list, us, dLo, dHi);
  }
}
