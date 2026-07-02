import { describe, expect, it } from 'vitest';
import {
  CastlingRights,
  Color,
  FenError,
  NO_SQUARE,
  Piece,
  PieceType,
  RANK_BB,
  SQ,
  SQUARE_BB,
  STARTING_FEN,
  formatFen,
  parseFen,
  popCount,
  startingPosition,
} from '../../src/index';
import { assertConsistent } from '../helpers';

const KIWIPETE_FEN = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';

describe('parseFen — starting position', () => {
  it('parses every component of the starting position', () => {
    const position = startingPosition();
    assertConsistent(position);

    expect(popCount(position.occupied())).toBe(32);
    expect(position.pieces(Color.White, PieceType.Pawn)).toBe(RANK_BB[1]!);
    expect(position.pieces(Color.Black, PieceType.Pawn)).toBe(RANK_BB[6]!);
    expect(position.pieceOn(SQ.A1)).toBe(Piece.WhiteRook);
    expect(position.pieceOn(SQ.B1)).toBe(Piece.WhiteKnight);
    expect(position.pieceOn(SQ.C8)).toBe(Piece.BlackBishop);
    expect(position.pieceOn(SQ.D1)).toBe(Piece.WhiteQueen);
    expect(position.pieceOn(SQ.E8)).toBe(Piece.BlackKing);
    expect(position.pieceOn(SQ.E4)).toBe(Piece.None);

    expect(position.sideToMove).toBe(Color.White);
    expect(position.castlingRights).toBe(CastlingRights.All);
    expect(position.epSquare).toBe(NO_SQUARE);
    expect(position.halfmoveClock).toBe(0);
    expect(position.fullmoveNumber).toBe(1);
  });
});

describe('parseFen / formatFen round trips', () => {
  const FENS = [
    STARTING_FEN,
    KIWIPETE_FEN,
    // Sparse endgame (perft "position 3").
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    // En passant available for Black after White's double push.
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
    // En passant available for White after Black's double push.
    'rnbqkbnr/ppp1pppp/8/3p4/8/8/PPPPPPPP/RNBQKBNR w KQkq d6 0 2',
    // Partial castling rights, black to move, nonzero clocks.
    'r3k2r/8/8/8/8/8/8/R3K2R b Kq - 13 47',
    // No castling rights at all.
    '4k3/8/8/8/8/8/8/4K3 w - - 99 200',
  ];

  it.each(FENS)('round-trips %s', (fen) => {
    const position = parseFen(fen);
    assertConsistent(position);
    expect(formatFen(position)).toBe(fen);
    // Parse the formatted output again: fixed point after one iteration.
    expect(formatFen(parseFen(formatFen(position)))).toBe(fen);
  });

  it('normalizes 4- and 5-field FENs to defaults on output', () => {
    const four = parseFen('4k3/8/8/8/8/8/8/4K3 w - -');
    expect(four.halfmoveClock).toBe(0);
    expect(four.fullmoveNumber).toBe(1);
    expect(formatFen(four)).toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');

    const five = parseFen('4k3/8/8/8/8/8/8/4K3 b - - 7');
    expect(five.halfmoveClock).toBe(7);
    expect(five.fullmoveNumber).toBe(1);
  });

  it('tolerates surrounding and repeated whitespace', () => {
    expect(formatFen(parseFen(`  ${STARTING_FEN.replace(/ /g, '   ')}  `))).toBe(STARTING_FEN);
  });
});

describe('parseFen — piece placement errors', () => {
  const CASES: [string, string, RegExp][] = [
    ['seven ranks', '8/8/8/8/8/8/4k2K w - - 0 1', /ranks/],
    ['nine ranks', '8/8/8/8/8/8/8/8/4k2K w - - 0 1', /ranks/],
    ['rank too short', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN w KQq - 0 1', /expected 8/],
    ['rank too long', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNRR w KQkq - 0 1', /more than 8/],
    ['bad piece character', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQXBNR w KQkq - 0 1', /'X'/],
    ['digit zero', 'rnbqkbnr/pppppppp/8/8/8/08/PPPPPPPP/RNBQKBNR w KQkq - 0 1', /'0'/],
    ['consecutive digits', 'rnbqkbnr/pppppppp/44/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', /consecutive digits/],
    ['pawn on rank 8', 'P3k3/8/8/8/8/8/8/4K3 w - - 0 1', /pawn on back rank/],
    ['pawn on rank 1', '4k3/8/8/8/8/8/8/p3K3 w - - 0 1', /pawn on back rank/],
    ['no white king', '4k3/8/8/8/8/8/8/8 w - - 0 1', /white king/],
    ['two black kings', '4k2k/8/8/8/8/8/8/4K3 w - - 0 1', /black king/],
  ];

  it.each(CASES)('rejects %s', (_label, fen, pattern) => {
    expect(() => parseFen(fen)).toThrow(FenError);
    expect(() => parseFen(fen)).toThrow(pattern);
  });
});

describe('parseFen — field errors', () => {
  const CASES: [string, string, RegExp][] = [
    ['too few fields', '4k3/8/8/8/8/8/8/4K3 w -', /4 to 6 fields/],
    ['too many fields', `${STARTING_FEN} extra`, /4 to 6 fields/],
    ['bad side to move', '4k3/8/8/8/8/8/8/4K3 x - - 0 1', /side to move/],
    ['bad castling letter', 'r3k2r/8/8/8/8/8/8/R3K2R w KQx - 0 1', /castling field/],
    ['unordered castling', 'r3k2r/8/8/8/8/8/8/R3K2R w QK - 0 1', /castling field/],
    ['duplicate castling', 'r3k2r/8/8/8/8/8/8/R3K2R w KK - 0 1', /castling field/],
    ['king moved but right kept', '4k3/8/8/8/8/8/8/R2K3R w K - 0 1', /castling right 'K'/],
    ['rook missing but right kept', 'r3k3/8/8/8/8/8/8/R3K2R w KQk - 0 1', /castling right 'k'/],
    ['ep not a square', '4k3/8/8/8/8/8/8/4K3 w - e9 0 1', /en-passant field/],
    ['ep on wrong rank for white', '4k3/8/8/8/8/8/8/4K3 w - e3 0 1', /rank 6/],
    ['ep on wrong rank for black', '4k3/8/8/8/8/8/8/4K3 b - e6 0 1', /rank 3/],
    ['ep without the pushed pawn', '4k3/8/8/8/8/8/8/4K3 w - e6 0 1', /requires a black pawn on e5/],
    ['negative halfmove clock', '4k3/8/8/8/8/8/8/4K3 w - - -1 1', /halfmove clock/],
    ['non-numeric halfmove clock', '4k3/8/8/8/8/8/8/4K3 w - - x 1', /halfmove clock/],
    ['fullmove number zero', '4k3/8/8/8/8/8/8/4K3 w - - 0 0', /fullmove number/],
  ];

  it.each(CASES)('rejects %s', (_label, fen, pattern) => {
    expect(() => parseFen(fen)).toThrow(FenError);
    expect(() => parseFen(fen)).toThrow(pattern);
  });

  it('accepts a valid en-passant square with the pushed pawn present', () => {
    const position = parseFen('rnbqkbnr/ppp1pppp/8/3p4/8/8/PPPPPPPP/RNBQKBNR w KQkq d6 0 2');
    expect(position.epSquare).toBe(SQ.D6);
    expect(position.pieceOn(SQ.D5)).toBe(Piece.BlackPawn);
  });
});

describe('formatFen from a hand-built position', () => {
  it('serializes pieces, rights and counters', () => {
    const position = parseFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    position.setPiece(SQ.C4, Piece.WhiteQueen);
    position.setPiece(SQ.H7, Piece.BlackPawn);
    position.halfmoveClock = 3;
    position.fullmoveNumber = 62;
    position.sideToMove = Color.Black;
    expect(formatFen(position)).toBe('4k3/7p/8/8/2Q5/8/8/4K3 b - - 3 62');
  });
});

describe('Kiwipete sanity', () => {
  it('places the well-known perft position correctly', () => {
    const position = parseFen(KIWIPETE_FEN);
    assertConsistent(position);
    expect(position.pieceOn(SQ.E5)).toBe(Piece.WhiteKnight);
    expect(position.pieceOn(SQ.D5)).toBe(Piece.WhitePawn);
    expect(position.pieceOn(SQ.A6)).toBe(Piece.BlackBishop);
    expect(position.pieceOn(SQ.H3)).toBe(Piece.BlackPawn);
    expect(position.pieces(Color.White, PieceType.Queen)).toBe(SQUARE_BB[SQ.F3]!);
    expect(position.castlingRights).toBe(CastlingRights.All);
  });
});
