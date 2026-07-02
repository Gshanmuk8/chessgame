import { describe, expect, it } from 'vitest';
import {
  type Bitboard,
  Color,
  Dir,
  EMPTY_BB,
  SQ,
  SQUARE_BB,
  betweenBB,
  bishopAttacksBB,
  fileOf,
  isSet,
  kingAttacksBB,
  knightAttacksBB,
  lineBB,
  makeSquare,
  pawnAttacksBB,
  queenAttacksBB,
  rankOf,
  rayBB,
  rookAttacksBB,
  squaresOf,
} from '../../src/index.ts';

/** Naive, obviously-correct slider attack computation for differential tests. */
function naiveSlider(sq: number, occupied: Bitboard, deltas: [number, number][]): Bitboard {
  let attacks = EMPTY_BB;
  for (const [df, dr] of deltas) {
    let file = fileOf(sq) + df;
    let rank = rankOf(sq) + dr;
    while (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
      const target = makeSquare(file, rank);
      attacks |= SQUARE_BB[target]!;
      if (isSet(occupied, target)) break;
      file += df;
      rank += dr;
    }
  }
  return attacks;
}

const ROOK_DELTAS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const BISHOP_DELTAS: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];

/** Deterministic xorshift32. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}

describe('slider attacks (differential vs naive ray walk)', () => {
  it('matches on the empty board and the full board for all 64 squares', () => {
    for (let sq = 0; sq < 64; sq++) {
      expect(rookAttacksBB(sq, EMPTY_BB)).toBe(naiveSlider(sq, EMPTY_BB, ROOK_DELTAS));
      expect(bishopAttacksBB(sq, EMPTY_BB)).toBe(naiveSlider(sq, EMPTY_BB, BISHOP_DELTAS));
      const full = 0xffff_ffff_ffff_ffffn;
      expect(rookAttacksBB(sq, full)).toBe(naiveSlider(sq, full, ROOK_DELTAS));
      expect(bishopAttacksBB(sq, full)).toBe(naiveSlider(sq, full, BISHOP_DELTAS));
    }
  });

  it('matches on 200 random occupancies per square', () => {
    const rng = makeRng(0xdecafbad);
    let failures = 0;
    for (let sq = 0; sq < 64; sq++) {
      for (let i = 0; i < 200; i++) {
        // Sparse-ish random occupancy (AND of two randoms ≈ 16 pieces).
        const occ =
          ((BigInt(rng() & rng()) << 32n) | BigInt(rng() & rng())) & 0xffff_ffff_ffff_ffffn;
        if (rookAttacksBB(sq, occ) !== naiveSlider(sq, occ, ROOK_DELTAS)) failures++;
        if (bishopAttacksBB(sq, occ) !== naiveSlider(sq, occ, BISHOP_DELTAS)) failures++;
      }
    }
    expect(failures).toBe(0);
  });

  it('queen attacks are the union of rook and bishop attacks', () => {
    const rng = makeRng(0xfeedface);
    for (let i = 0; i < 200; i++) {
      const sq = rng() % 64;
      const occ = ((BigInt(rng()) << 32n) | BigInt(rng())) & 0xffff_ffff_ffff_ffffn;
      expect(queenAttacksBB(sq, occ)).toBe(rookAttacksBB(sq, occ) | bishopAttacksBB(sq, occ));
    }
  });

  it('slider attacks include the first blocker but nothing behind it', () => {
    // Rook on d4, blockers on d6 and f4.
    const occ = SQUARE_BB[SQ.D6]! | SQUARE_BB[SQ.F4]!;
    const attacks = rookAttacksBB(SQ.D4, occ);
    expect(isSet(attacks, SQ.D5)).toBe(true);
    expect(isSet(attacks, SQ.D6)).toBe(true);
    expect(isSet(attacks, SQ.D7)).toBe(false);
    expect(isSet(attacks, SQ.E4)).toBe(true);
    expect(isSet(attacks, SQ.F4)).toBe(true);
    expect(isSet(attacks, SQ.G4)).toBe(false);
    expect(isSet(attacks, SQ.A4)).toBe(true); // no blocker west
    expect(isSet(attacks, SQ.D1)).toBe(true); // no blocker south
  });
});

describe('leaper and pawn attack tables', () => {
  it('knight attacks match the delta definition on all squares', () => {
    for (let sq = 0; sq < 64; sq++) {
      const expected = new Set<number>();
      for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
        const f = fileOf(sq) + df!;
        const r = rankOf(sq) + dr!;
        if (f >= 0 && f < 8 && r >= 0 && r < 8) expected.add(makeSquare(f, r));
      }
      expect(new Set(squaresOf(knightAttacksBB(sq)))).toEqual(expected);
    }
  });

  it('king attacks have the right shape at corners, edges and center', () => {
    expect(squaresOf(kingAttacksBB(SQ.A1))).toEqual([SQ.B1, SQ.A2, SQ.B2]);
    expect(squaresOf(kingAttacksBB(SQ.H8))).toEqual([SQ.G7, SQ.H7, SQ.G8]);
    expect(squaresOf(kingAttacksBB(SQ.E4))).toHaveLength(8);
    expect(squaresOf(kingAttacksBB(SQ.A4))).toHaveLength(5);
  });

  it('pawn attacks go the right way and respect board edges', () => {
    expect(squaresOf(pawnAttacksBB(Color.White, SQ.E4))).toEqual([SQ.D5, SQ.F5]);
    expect(squaresOf(pawnAttacksBB(Color.Black, SQ.E4))).toEqual([SQ.D3, SQ.F3]);
    expect(squaresOf(pawnAttacksBB(Color.White, SQ.A2))).toEqual([SQ.B3]);
    expect(squaresOf(pawnAttacksBB(Color.White, SQ.H2))).toEqual([SQ.G3]);
    expect(squaresOf(pawnAttacksBB(Color.Black, SQ.A7))).toEqual([SQ.B6]);
  });
});

describe('geometry tables', () => {
  it('rays run from the square exclusive to the board edge', () => {
    expect(squaresOf(rayBB(Dir.North, SQ.E4))).toEqual([SQ.E5, SQ.E6, SQ.E7, SQ.E8]);
    expect(squaresOf(rayBB(Dir.SouthWest, SQ.E4))).toEqual([SQ.B1, SQ.C2, SQ.D3]);
    expect(rayBB(Dir.North, SQ.E8)).toBe(EMPTY_BB);
    expect(rayBB(Dir.West, SQ.A4)).toBe(EMPTY_BB);
  });

  it('between is exclusive, symmetric, and empty for non-aligned squares', () => {
    expect(squaresOf(betweenBB(SQ.A1, SQ.A4))).toEqual([SQ.A2, SQ.A3]);
    expect(betweenBB(SQ.A1, SQ.A4)).toBe(betweenBB(SQ.A4, SQ.A1));
    expect(betweenBB(SQ.A1, SQ.B3)).toBe(EMPTY_BB); // knight relation
    expect(betweenBB(SQ.A1, SQ.B2)).toBe(EMPTY_BB); // adjacent
    expect(squaresOf(betweenBB(SQ.A1, SQ.H8))).toEqual([
      SQ.B2, SQ.C3, SQ.D4, SQ.E5, SQ.F6, SQ.G7,
    ]);
  });

  it('line runs edge to edge through aligned squares and includes both', () => {
    const line = lineBB(SQ.C3, SQ.E5);
    expect(squaresOf(line)).toEqual([SQ.A1, SQ.B2, SQ.C3, SQ.D4, SQ.E5, SQ.F6, SQ.G7, SQ.H8]);
    expect(lineBB(SQ.C3, SQ.E4)).toBe(EMPTY_BB); // not aligned
    expect(lineBB(SQ.E4, SQ.E4)).toBe(EMPTY_BB); // degenerate
  });
});
