import { describe, expect, it } from 'vitest';
import {
  EMPTY_BB,
  FILE_BB,
  FULL_BB,
  RANK_BB,
  SQ,
  SQUARE_BB,
  bbToString,
  clearBit,
  isSet,
  lsb,
  moreThanOne,
  msb,
  popCount,
  setBit,
  shiftEast,
  shiftNorth,
  shiftNorthEast,
  shiftNorthWest,
  shiftSouth,
  shiftSouthEast,
  shiftSouthWest,
  shiftWest,
  squaresOf,
} from '../../src/index';

describe('square, file and rank masks', () => {
  it('SQUARE_BB holds exactly one bit per square', () => {
    let union = EMPTY_BB;
    for (let square = 0; square < 64; square++) {
      const bb = SQUARE_BB[square]!;
      expect(popCount(bb)).toBe(1);
      expect(lsb(bb)).toBe(square);
      expect(msb(bb)).toBe(square);
      expect(union & bb).toBe(EMPTY_BB);
      union |= bb;
    }
    expect(union).toBe(FULL_BB);
  });

  it('files are disjoint and cover the board', () => {
    let union = EMPTY_BB;
    for (let file = 0; file < 8; file++) {
      const bb = FILE_BB[file]!;
      expect(popCount(bb)).toBe(8);
      expect(union & bb).toBe(EMPTY_BB);
      union |= bb;
    }
    expect(union).toBe(FULL_BB);
    expect(isSet(FILE_BB[4]!, SQ.E4)).toBe(true);
    expect(isSet(FILE_BB[4]!, SQ.D4)).toBe(false);
  });

  it('ranks are disjoint and cover the board', () => {
    let union = EMPTY_BB;
    for (let rank = 0; rank < 8; rank++) {
      const bb = RANK_BB[rank]!;
      expect(popCount(bb)).toBe(8);
      expect(union & bb).toBe(EMPTY_BB);
      union |= bb;
    }
    expect(union).toBe(FULL_BB);
    expect(isSet(RANK_BB[3]!, SQ.E4)).toBe(true);
    expect(isSet(RANK_BB[3]!, SQ.E5)).toBe(false);
  });
});

describe('popCount', () => {
  it('handles boundary values', () => {
    expect(popCount(EMPTY_BB)).toBe(0);
    expect(popCount(FULL_BB)).toBe(64);
    expect(popCount(SQUARE_BB[SQ.A1]!)).toBe(1);
    expect(popCount(SQUARE_BB[SQ.H8]!)).toBe(1);
    expect(popCount(0xffff_ffffn)).toBe(32); // low half only
    expect(popCount(0xffff_ffff_0000_0000n)).toBe(32); // high half only
  });

  it('matches a naive bit loop on mixed patterns', () => {
    const samples = [
      0x0123_4567_89ab_cdefn,
      0x8000_0000_0000_0001n,
      0x5555_5555_5555_5555n,
      0xaaaa_aaaa_aaaa_aaaan,
    ];
    for (const bb of samples) {
      let expected = 0;
      for (let i = 0n; i < 64n; i++) if ((bb >> i) & 1n) expected++;
      expect(popCount(bb)).toBe(expected);
    }
  });
});

describe('bit scans', () => {
  it('finds lsb and msb across both 32-bit halves', () => {
    const bb = SQUARE_BB[SQ.D1]! | SQUARE_BB[SQ.C6]!; // bits 3 and 42
    expect(lsb(bb)).toBe(SQ.D1);
    expect(msb(bb)).toBe(SQ.C6);
    expect(lsb(FULL_BB)).toBe(0);
    expect(msb(FULL_BB)).toBe(63);
    expect(lsb(SQUARE_BB[63]!)).toBe(63);
    expect(msb(SQUARE_BB[0]!)).toBe(0);
  });

  it('handles a bitboard whose low half is empty', () => {
    const bb = 0x0000_0100_0000_0000n; // bit 40 = a6
    expect(lsb(bb)).toBe(SQ.A6);
    expect(msb(bb)).toBe(SQ.A6);
  });
});

describe('single-step shifts', () => {
  it('moves single bits in the right direction', () => {
    const e4 = SQUARE_BB[SQ.E4]!;
    expect(shiftNorth(e4)).toBe(SQUARE_BB[SQ.E5]!);
    expect(shiftSouth(e4)).toBe(SQUARE_BB[SQ.E3]!);
    expect(shiftEast(e4)).toBe(SQUARE_BB[SQ.F4]!);
    expect(shiftWest(e4)).toBe(SQUARE_BB[SQ.D4]!);
    expect(shiftNorthEast(e4)).toBe(SQUARE_BB[SQ.F5]!);
    expect(shiftNorthWest(e4)).toBe(SQUARE_BB[SQ.D5]!);
    expect(shiftSouthEast(e4)).toBe(SQUARE_BB[SQ.F3]!);
    expect(shiftSouthWest(e4)).toBe(SQUARE_BB[SQ.D3]!);
  });

  it('does not wrap around board edges', () => {
    expect(shiftNorth(RANK_BB[7]!)).toBe(EMPTY_BB);
    expect(shiftSouth(RANK_BB[0]!)).toBe(EMPTY_BB);
    expect(shiftEast(FILE_BB[7]!)).toBe(EMPTY_BB);
    expect(shiftWest(FILE_BB[0]!)).toBe(EMPTY_BB);
    expect(shiftNorthEast(SQUARE_BB[SQ.H4]!)).toBe(EMPTY_BB);
    expect(shiftSouthEast(SQUARE_BB[SQ.H4]!)).toBe(EMPTY_BB);
    expect(shiftNorthWest(SQUARE_BB[SQ.A4]!)).toBe(EMPTY_BB);
    expect(shiftSouthWest(SQUARE_BB[SQ.A4]!)).toBe(EMPTY_BB);
    expect(shiftNorthEast(SQUARE_BB[SQ.H8]!)).toBe(EMPTY_BB);
    expect(shiftSouthWest(SQUARE_BB[SQ.A1]!)).toBe(EMPTY_BB);
  });

  it('shifts full-board patterns without leaking past 64 bits', () => {
    expect(shiftNorth(FULL_BB)).toBe(FULL_BB & ~RANK_BB[0]!);
    expect(shiftEast(FULL_BB)).toBe(FULL_BB & ~FILE_BB[0]!);
    expect(shiftNorth(FULL_BB) <= FULL_BB).toBe(true);
  });
});

describe('bit manipulation helpers', () => {
  it('sets, tests and clears bits', () => {
    let bb = EMPTY_BB;
    bb = setBit(bb, SQ.C3);
    bb = setBit(bb, SQ.F7);
    expect(isSet(bb, SQ.C3)).toBe(true);
    expect(isSet(bb, SQ.F7)).toBe(true);
    expect(isSet(bb, SQ.C4)).toBe(false);
    bb = clearBit(bb, SQ.C3);
    expect(isSet(bb, SQ.C3)).toBe(false);
    expect(popCount(bb)).toBe(1);
  });

  it('detects multiple set bits', () => {
    expect(moreThanOne(EMPTY_BB)).toBe(false);
    expect(moreThanOne(SQUARE_BB[SQ.E4]!)).toBe(false);
    expect(moreThanOne(SQUARE_BB[SQ.E4]! | SQUARE_BB[SQ.E5]!)).toBe(true);
    expect(moreThanOne(FULL_BB)).toBe(true);
  });

  it('lists squares in ascending order', () => {
    expect(squaresOf(EMPTY_BB)).toEqual([]);
    const bb = SQUARE_BB[SQ.H8]! | SQUARE_BB[SQ.A1]! | SQUARE_BB[SQ.E4]!;
    expect(squaresOf(bb)).toEqual([SQ.A1, SQ.E4, SQ.H8]);
  });

  it('renders a readable diagram', () => {
    const diagram = bbToString(SQUARE_BB[SQ.A1]!);
    const lines = diagram.split('\n');
    expect(lines).toHaveLength(9);
    expect(lines[8]).toContain('a b c d e f g h');
    expect(lines[7]).toBe('1  X . . . . . . .');
  });
});
