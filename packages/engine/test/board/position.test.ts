import { describe, expect, it } from 'vitest';
import {
  Color,
  NO_SQUARE,
  Piece,
  PieceType,
  Position,
  SQ,
  SQUARE_BB,
  popCount,
} from '../../src/index';
import { assertConsistent } from '../helpers';

describe('Position piece placement', () => {
  it('starts empty and consistent', () => {
    const position = new Position();
    expect(position.occupied()).toBe(0n);
    expect(position.pieceOn(SQ.E4)).toBe(Piece.None);
    expect(position.kingSquare(Color.White)).toBe(NO_SQUARE);
    assertConsistent(position);
  });

  it('keeps bitboards and mailbox in sync through set/remove', () => {
    const position = new Position();
    position.setPiece(SQ.E1, Piece.WhiteKing);
    position.setPiece(SQ.E8, Piece.BlackKing);
    position.setPiece(SQ.D4, Piece.WhitePawn);
    assertConsistent(position);

    expect(position.pieceOn(SQ.D4)).toBe(Piece.WhitePawn);
    expect(position.pieces(Color.White, PieceType.Pawn)).toBe(SQUARE_BB[SQ.D4]!);
    expect(position.kingSquare(Color.White)).toBe(SQ.E1);
    expect(position.kingSquare(Color.Black)).toBe(SQ.E8);
    expect(popCount(position.occupied())).toBe(3);

    const removed = position.removePiece(SQ.D4);
    expect(removed).toBe(Piece.WhitePawn);
    expect(position.pieceOn(SQ.D4)).toBe(Piece.None);
    expect(popCount(position.occupied())).toBe(2);
    assertConsistent(position);
  });

  it('rejects invalid mutations', () => {
    const position = new Position();
    position.setPiece(SQ.E4, Piece.WhiteKnight);
    expect(() => position.setPiece(SQ.E4, Piece.BlackQueen)).toThrow(/already occupied/);
    expect(() => position.setPiece(SQ.D4, Piece.None)).toThrow(/Piece.None/);
    expect(() => position.removePiece(SQ.D4)).toThrow(/empty/);
    assertConsistent(position);
  });
});

describe('Position clone', () => {
  it('produces an independent deep copy', () => {
    const original = new Position();
    original.setPiece(SQ.E1, Piece.WhiteKing);
    original.setPiece(SQ.E8, Piece.BlackKing);
    original.setPiece(SQ.C7, Piece.BlackPawn);
    original.sideToMove = Color.Black;
    original.castlingRights = 5;
    original.epSquare = SQ.D3;
    original.halfmoveClock = 12;
    original.fullmoveNumber = 34;

    const copy = original.clone();
    expect(copy.pieceOn(SQ.C7)).toBe(Piece.BlackPawn);
    expect(copy.sideToMove).toBe(Color.Black);
    expect(copy.castlingRights).toBe(5);
    expect(copy.epSquare).toBe(SQ.D3);
    expect(copy.halfmoveClock).toBe(12);
    expect(copy.fullmoveNumber).toBe(34);
    assertConsistent(copy);

    copy.removePiece(SQ.C7);
    copy.setPiece(SQ.C5, Piece.BlackPawn);
    copy.sideToMove = Color.White;
    expect(original.pieceOn(SQ.C7)).toBe(Piece.BlackPawn);
    expect(original.pieceOn(SQ.C5)).toBe(Piece.None);
    expect(original.sideToMove).toBe(Color.Black);
    assertConsistent(original);
    assertConsistent(copy);
  });
});

describe('Position rendering', () => {
  it('prints an ASCII board', () => {
    const position = new Position();
    position.setPiece(SQ.E1, Piece.WhiteKing);
    position.setPiece(SQ.E8, Piece.BlackKing);
    const text = position.toString();
    const lines = text.split('\n');
    expect(lines[0]).toBe('8  . . . . k . . .');
    expect(lines[7]).toBe('1  . . . . K . . .');
  });
});
