import { describe, expect, it } from 'vitest';
import {
  SQ,
  fileOf,
  makeSquare,
  parseSquare,
  rankOf,
  squareName,
  tryParseSquare,
} from '../../src/index';

describe('square mapping', () => {
  it('uses little-endian rank-file: a1=0, h1=7, a8=56, h8=63', () => {
    expect(SQ.A1).toBe(0);
    expect(SQ.H1).toBe(7);
    expect(SQ.A8).toBe(56);
    expect(SQ.H8).toBe(63);
    expect(SQ.E4).toBe(28);
  });

  it('decomposes and recomposes every square', () => {
    for (let square = 0; square < 64; square++) {
      const file = fileOf(square);
      const rank = rankOf(square);
      expect(file).toBeGreaterThanOrEqual(0);
      expect(file).toBeLessThan(8);
      expect(rank).toBeGreaterThanOrEqual(0);
      expect(rank).toBeLessThan(8);
      expect(makeSquare(file, rank)).toBe(square);
    }
  });
});

describe('square names', () => {
  it('produces algebraic names', () => {
    expect(squareName(SQ.A1)).toBe('a1');
    expect(squareName(SQ.E4)).toBe('e4');
    expect(squareName(SQ.H8)).toBe('h8');
  });

  it('round-trips all 64 squares through name and parse', () => {
    for (let square = 0; square < 64; square++) {
      expect(parseSquare(squareName(square))).toBe(square);
    }
  });

  it('rejects malformed names', () => {
    for (const bad of ['', 'e', 'e44', 'i1', 'a9', 'a0', '4e', 'E4', ' e4']) {
      expect(tryParseSquare(bad), `"${bad}" should not parse`).toBeNull();
      expect(() => parseSquare(bad)).toThrow(/Invalid square name/);
    }
  });
});
