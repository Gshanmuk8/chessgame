import { describe, expect, it } from 'vitest';
import {
  CastlingRights,
  MoveFlag,
  MoveList,
  NO_SQUARE,
  Piece,
  SQ,
  STARTING_FEN,
  formatFen,
  generateMoves,
  makeMove,
  moveToUci,
  parseFen,
} from '../../src/index.ts';
import { assertConsistent, checkInvariants, snapshot } from '../helpers.ts';

const TRICKY_FENS: [fen: string, depth: number][] = [
  [STARTING_FEN, 3],
  // Kiwipete: castling both sides, pins, promotions one move away.
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 2],
  // Promotions and underpromotions imminent.
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3],
  // En passant available.
  ['rnbqkbnr/ppp1pppp/8/3p4/8/8/PPPPPPPP/RNBQKBNR w KQkq d6 0 2', 3],
  // Sparse endgame.
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4],
];

/**
 * Recursively make/unmake every legal move to `depth`, asserting that unmake
 * restores the exact prior state (bitboard pairs, mailbox, all scalars) and
 * that every intermediate position satisfies all representation invariants.
 * Uses the throw-based checkers, not vitest assertions: this walks hundreds
 * of thousands of nodes and per-node `expect()` overhead would dominate.
 */
function verifyMakeUnmake(fen: string, depth: number): void {
  const pos = parseFen(fen);
  const recurse = (d: number): void => {
    if (d === 0) return;
    const before = snapshot(pos);
    const list = new MoveList();
    generateMoves(pos, list);
    for (let i = 0; i < list.length; i++) {
      const move = list.get(i);
      pos.makeMove(move);
      checkInvariants(pos);
      recurse(d - 1);
      pos.unmakeMove(move);
      if (snapshot(pos) !== before) {
        throw new Error(`make/unmake of ${moveToUci(move)} did not restore state in "${fen}"`);
      }
    }
  };
  recurse(depth);
}

describe('make/unmake restores exact state', () => {
  it.each(TRICKY_FENS)(
    'over all legal move sequences from %s (depth %i)',
    (fen, depth) => {
      verifyMakeUnmake(fen, depth);
    },
    30_000,
  );
});

describe('makeMove bookkeeping', () => {
  it('updates side, clocks and counters', () => {
    const pos = parseFen(STARTING_FEN);
    pos.makeMove(makeMove(SQ.G1, SQ.F3, MoveFlag.Quiet));
    expect(pos.halfmoveClock).toBe(1); // knight move: no reset
    expect(pos.fullmoveNumber).toBe(1);
    pos.makeMove(makeMove(SQ.B8, SQ.C6, MoveFlag.Quiet));
    expect(pos.fullmoveNumber).toBe(2); // incremented after Black
    pos.makeMove(makeMove(SQ.E2, SQ.E4, MoveFlag.DoublePawnPush));
    expect(pos.halfmoveClock).toBe(0); // pawn move resets
  });

  it('sets the en-passant square only when an enemy pawn can capture', () => {
    // After e2e4 from the start position no black pawn attacks e3.
    const pos = parseFen(STARTING_FEN);
    pos.makeMove(makeMove(SQ.E2, SQ.E4, MoveFlag.DoublePawnPush));
    expect(pos.epSquare).toBe(NO_SQUARE);

    // Black pawn on d4: now e2e4 exposes a real ep capture on e3.
    const pos2 = parseFen('rnbqkbnr/ppp1pppp/8/8/3p4/8/PPPPPPPP/RNBQKBNR w KQkq - 0 3');
    pos2.makeMove(makeMove(SQ.E2, SQ.E4, MoveFlag.DoublePawnPush));
    expect(pos2.epSquare).toBe(SQ.E3);
  });

  it('executes en passant, removing the captured pawn from its own square', () => {
    const pos = parseFen('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3');
    pos.makeMove(makeMove(SQ.D4, SQ.E3, MoveFlag.EnPassant));
    expect(pos.pieceOn(SQ.E3)).toBe(Piece.BlackPawn);
    expect(pos.pieceOn(SQ.E4)).toBe(Piece.None);
    expect(pos.pieceOn(SQ.D4)).toBe(Piece.None);
    assertConsistent(pos);
    pos.unmakeMove(makeMove(SQ.D4, SQ.E3, MoveFlag.EnPassant));
    expect(pos.pieceOn(SQ.E4)).toBe(Piece.WhitePawn);
    expect(pos.pieceOn(SQ.D4)).toBe(Piece.BlackPawn);
    expect(pos.epSquare).toBe(SQ.E3);
  });

  it('moves the rook during castling, both sides, both colors', () => {
    const pos = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    pos.makeMove(makeMove(SQ.E1, SQ.G1, MoveFlag.KingCastle));
    expect(pos.pieceOn(SQ.G1)).toBe(Piece.WhiteKing);
    expect(pos.pieceOn(SQ.F1)).toBe(Piece.WhiteRook);
    expect(pos.pieceOn(SQ.H1)).toBe(Piece.None);
    expect(pos.castlingRights & (CastlingRights.WhiteKingside | CastlingRights.WhiteQueenside)).toBe(0);
    pos.makeMove(makeMove(SQ.E8, SQ.C8, MoveFlag.QueenCastle));
    expect(pos.pieceOn(SQ.C8)).toBe(Piece.BlackKing);
    expect(pos.pieceOn(SQ.D8)).toBe(Piece.BlackRook);
    expect(pos.pieceOn(SQ.A8)).toBe(Piece.None);
    expect(pos.castlingRights).toBe(CastlingRights.None);
    assertConsistent(pos);
  });

  it('clears castling rights when a rook is captured on its home square', () => {
    const pos = parseFen('r3k2r/8/8/8/8/8/6q1/R3K2R b KQkq - 0 1');
    // Black queen takes h1 rook: White loses kingside rights only.
    pos.makeMove(makeMove(SQ.G2, SQ.H1, MoveFlag.Capture));
    expect(pos.castlingRights & CastlingRights.WhiteKingside).toBe(0);
    expect(pos.castlingRights & CastlingRights.WhiteQueenside).toBe(CastlingRights.WhiteQueenside);
    expect(pos.castlingRights & CastlingRights.BlackKingside).toBe(CastlingRights.BlackKingside);
  });

  it('promotes with and without capture, and unpromotes on unmake', () => {
    const pos = parseFen('n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1');
    const snap = snapshot(pos);

    const capturePromo = makeMove(SQ.G2, SQ.H1, MoveFlag.QueenPromotionCapture);
    pos.makeMove(capturePromo);
    expect(pos.pieceOn(SQ.H1)).toBe(Piece.BlackQueen);
    expect(pos.pieceOn(SQ.G2)).toBe(Piece.None);
    assertConsistent(pos);
    pos.unmakeMove(capturePromo);
    expect(snapshot(pos)).toBe(snap);
    expect(pos.pieceOn(SQ.H1)).toBe(Piece.WhiteKnight);

    const quietPromo = makeMove(SQ.G2, SQ.G1, MoveFlag.KnightPromotion);
    pos.makeMove(quietPromo);
    expect(pos.pieceOn(SQ.G1)).toBe(Piece.BlackKnight);
    assertConsistent(pos);
    pos.unmakeMove(quietPromo);
    expect(snapshot(pos)).toBe(snap);
  });

  it('supports deep make/unmake sequences beyond the initial undo capacity', () => {
    // 300 reversible knight moves exceed the initial 256-slot undo stack.
    const pos = parseFen('4k3/8/8/8/8/8/8/N3K3 w - - 0 1');
    const outAndBack = [
      makeMove(SQ.A1, SQ.B3, MoveFlag.Quiet),
      makeMove(SQ.E8, SQ.D8, MoveFlag.Quiet),
      makeMove(SQ.B3, SQ.A1, MoveFlag.Quiet),
      makeMove(SQ.D8, SQ.E8, MoveFlag.Quiet),
    ];
    const made: number[] = [];
    for (let i = 0; i < 80; i++) {
      for (const move of outAndBack) {
        pos.makeMove(move);
        made.push(move);
      }
    }
    expect(made.length).toBeGreaterThan(256);
    for (let i = made.length - 1; i >= 0; i--) pos.unmakeMove(made[i]!);
    expect(formatFen(pos)).toBe('4k3/8/8/8/8/8/8/N3K3 w - - 0 1');
  });
});
