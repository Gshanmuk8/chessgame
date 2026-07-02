import { describe, expect, it } from 'vitest';
import {
  MoveFlag,
  NO_MOVE,
  PieceType,
  SQ,
  isCapture,
  isCastle,
  isEnPassant,
  isPromotion,
  makeMove,
  moveFlagOf,
  moveFrom,
  moveTo,
  moveToUci,
  promotionPieceType,
} from '../../src/index';

const ALL_FLAGS = Object.values(MoveFlag);

describe('move encoding', () => {
  it('round-trips every from/to/flag combination', () => {
    // 64 * 64 * 16 = 65 536 combinations — cheap enough to test exhaustively,
    // but with plain comparisons: 300k+ expect() calls would take seconds.
    const failures: string[] = [];
    for (const flag of ALL_FLAGS) {
      for (let from = 0; from < 64; from++) {
        for (let to = 0; to < 64; to++) {
          const move = makeMove(from, to, flag);
          if (
            moveFrom(move) !== from ||
            moveTo(move) !== to ||
            moveFlagOf(move) !== flag ||
            move < 0 ||
            move >= 1 << 16
          ) {
            failures.push(`from=${from} to=${to} flag=${flag} encoded=${move}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('encodes NO_MOVE as zero', () => {
    expect(NO_MOVE).toBe(0);
    expect(makeMove(SQ.A1, SQ.A1, MoveFlag.Quiet)).toBe(NO_MOVE);
  });
});

describe('move predicates', () => {
  const CAPTURE_FLAGS = new Set<number>([
    MoveFlag.Capture,
    MoveFlag.EnPassant,
    MoveFlag.KnightPromotionCapture,
    MoveFlag.BishopPromotionCapture,
    MoveFlag.RookPromotionCapture,
    MoveFlag.QueenPromotionCapture,
  ]);
  const PROMOTION_FLAGS = new Set<number>([
    MoveFlag.KnightPromotion,
    MoveFlag.BishopPromotion,
    MoveFlag.RookPromotion,
    MoveFlag.QueenPromotion,
    MoveFlag.KnightPromotionCapture,
    MoveFlag.BishopPromotionCapture,
    MoveFlag.RookPromotionCapture,
    MoveFlag.QueenPromotionCapture,
  ]);

  it('classifies captures, promotions, en passant and castling by flag', () => {
    for (const flag of ALL_FLAGS) {
      const move = makeMove(SQ.E2, SQ.E4, flag);
      expect(isCapture(move)).toBe(CAPTURE_FLAGS.has(flag));
      expect(isPromotion(move)).toBe(PROMOTION_FLAGS.has(flag));
      expect(isEnPassant(move)).toBe(flag === MoveFlag.EnPassant);
      expect(isCastle(move)).toBe(flag === MoveFlag.KingCastle || flag === MoveFlag.QueenCastle);
    }
  });

  it('extracts the promotion piece type', () => {
    expect(promotionPieceType(makeMove(SQ.E7, SQ.E8, MoveFlag.KnightPromotion))).toBe(
      PieceType.Knight,
    );
    expect(promotionPieceType(makeMove(SQ.E7, SQ.E8, MoveFlag.BishopPromotion))).toBe(
      PieceType.Bishop,
    );
    expect(promotionPieceType(makeMove(SQ.E7, SQ.E8, MoveFlag.RookPromotionCapture))).toBe(
      PieceType.Rook,
    );
    expect(promotionPieceType(makeMove(SQ.E7, SQ.E8, MoveFlag.QueenPromotionCapture))).toBe(
      PieceType.Queen,
    );
  });
});

describe('UCI notation', () => {
  it('formats plain moves', () => {
    expect(moveToUci(makeMove(SQ.E2, SQ.E4, MoveFlag.DoublePawnPush))).toBe('e2e4');
    expect(moveToUci(makeMove(SQ.G1, SQ.F3, MoveFlag.Quiet))).toBe('g1f3');
    expect(moveToUci(makeMove(SQ.E1, SQ.G1, MoveFlag.KingCastle))).toBe('e1g1');
  });

  it('appends the promotion piece letter', () => {
    expect(moveToUci(makeMove(SQ.E7, SQ.E8, MoveFlag.QueenPromotion))).toBe('e7e8q');
    expect(moveToUci(makeMove(SQ.A2, SQ.B1, MoveFlag.KnightPromotionCapture))).toBe('a2b1n');
    expect(moveToUci(makeMove(SQ.H7, SQ.H8, MoveFlag.RookPromotion))).toBe('h7h8r');
    expect(moveToUci(makeMove(SQ.C7, SQ.C8, MoveFlag.BishopPromotion))).toBe('c7c8b');
  });
});
