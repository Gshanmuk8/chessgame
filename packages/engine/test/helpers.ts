import { expect } from 'vitest';
import {
  type Position,
  Color,
  EMPTY_BB,
  Piece,
  PIECE_COUNT,
  isSet,
  pieceColorOf,
} from '../src/index.ts';

/**
 * Assert every internal invariant of a Position's redundant representations:
 * piece bitboards are pairwise disjoint, color occupancy is exactly the union
 * of that color's piece boards, total occupancy is the union of both colors,
 * and the mailbox agrees with the bitboards square by square. Reads through
 * the cold bigint accessors, which exercises the lo/hi pair reassembly too.
 */
export function assertConsistent(position: Position): void {
  let white = EMPTY_BB;
  let black = EMPTY_BB;
  let seen = EMPTY_BB;

  for (let piece = 0; piece < PIECE_COUNT; piece++) {
    const bb = position.bb(piece);
    expect(bb & seen, `piece bitboard ${piece} overlaps another piece bitboard`).toBe(EMPTY_BB);
    seen |= bb;
    if (pieceColorOf(piece as Piece) === Color.White) white |= bb;
    else black |= bb;
  }

  expect(position.occupiedBy(Color.White)).toBe(white);
  expect(position.occupiedBy(Color.Black)).toBe(black);
  expect(position.occupied()).toBe(white | black);

  for (let square = 0; square < 64; square++) {
    const piece = position.pieceOn(square);
    if (piece === Piece.None) {
      expect(
        isSet(position.occupied(), square),
        `mailbox empty but occupancy set at ${square}`,
      ).toBe(false);
    } else {
      expect(
        isSet(position.bb(piece), square),
        `mailbox has piece ${piece} at ${square} but its bitboard bit is clear`,
      ).toBe(true);
    }
  }
}

/**
 * Fast invariant check for use inside exhaustive recursive tests: identical
 * coverage to {@link assertConsistent} but pure int32 comparisons and plain
 * throws — no vitest assertion overhead, no bigint assembly. Keeps
 * hundred-thousand-node make/unmake sweeps affordable.
 */
export function checkInvariants(position: Position): void {
  const bbLo = position.bbLo;
  const bbHi = position.bbHi;
  let whiteLo = 0;
  let whiteHi = 0;
  let blackLo = 0;
  let blackHi = 0;
  let seenLo = 0;
  let seenHi = 0;

  for (let piece = 0; piece < PIECE_COUNT; piece++) {
    const lo = bbLo[piece]!;
    const hi = bbHi[piece]!;
    if ((lo & seenLo) !== 0 || (hi & seenHi) !== 0) {
      throw new Error(`piece bitboard ${piece} overlaps another piece bitboard`);
    }
    seenLo |= lo;
    seenHi |= hi;
    if (piece < 6) {
      whiteLo |= lo;
      whiteHi |= hi;
    } else {
      blackLo |= lo;
      blackHi |= hi;
    }
  }

  if (bbLo[12] !== whiteLo || bbHi[12] !== whiteHi) throw new Error('white occupancy mismatch');
  if (bbLo[13] !== blackLo || bbHi[13] !== blackHi) throw new Error('black occupancy mismatch');
  if (bbLo[14] !== (whiteLo | blackLo) || bbHi[14] !== (whiteHi | blackHi)) {
    throw new Error('total occupancy mismatch');
  }

  for (let square = 0; square < 64; square++) {
    const piece = position.board[square]!;
    const bit = 1 << (square & 31);
    const inAll = ((square < 32 ? bbLo[14]! : bbHi[14]!) & bit) !== 0;
    if (piece === Piece.None) {
      if (inAll) throw new Error(`mailbox empty but occupancy set at square ${square}`);
    } else {
      const inPiece = ((square < 32 ? bbLo[piece]! : bbHi[piece]!) & bit) !== 0;
      if (!inPiece) throw new Error(`mailbox piece ${piece} missing from bitboard at ${square}`);
    }
  }
}

/** Full comparable snapshot of a position's externally visible state. */
export function snapshot(position: Position): string {
  return [
    Array.from(position.bbLo).join(','),
    Array.from(position.bbHi).join(','),
    Array.from(position.board).join(','),
    position.sideToMove,
    position.castlingRights,
    position.epSquare,
    position.halfmoveClock,
    position.fullmoveNumber,
  ].join('|');
}
