/**
 * Milestone 1 micro-benchmarks: bitboard primitives and FEN parsing.
 *
 * These establish the baseline for the `bigint` bitboard decision. The
 * numbers that matter long-term are perft nps (Milestone 2) and search nps
 * (Milestone 4); these micro-benchmarks exist so a regression in the
 * primitives is visible immediately rather than buried in perft.
 */

import { bench, describe } from 'vitest';
import {
  type Bitboard,
  STARTING_FEN,
  formatFen,
  lsb,
  parseFen,
  popCount,
  shiftNorthEast,
  startingPosition,
} from '../src/index';

/** Deterministic xorshift32 so runs are comparable. */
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

const rng = makeRng(0x9e3779b9);
const BOARDS: Bitboard[] = [];
for (let i = 0; i < 1024; i++) {
  BOARDS.push((BigInt(rng()) << 32n) | BigInt(rng()));
}

const KIWIPETE_FEN = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';

describe('bitboard primitives (1024 boards per iteration)', () => {
  bench('popCount', () => {
    let sum = 0;
    for (const bb of BOARDS) sum += popCount(bb);
    if (sum < 0) throw new Error('unreachable');
  });

  bench('lsb', () => {
    let sum = 0;
    for (const bb of BOARDS) {
      if (bb !== 0n) sum += lsb(bb);
    }
    if (sum < 0) throw new Error('unreachable');
  });

  bench('pop all bits (lsb + clear loop)', () => {
    let sum = 0;
    for (let bb of BOARDS) {
      while (bb !== 0n) {
        sum += lsb(bb);
        bb &= bb - 1n;
      }
    }
    if (sum < 0) throw new Error('unreachable');
  });

  bench('shiftNorthEast', () => {
    let acc = 0n;
    for (const bb of BOARDS) acc ^= shiftNorthEast(bb);
    if (acc < 0n) throw new Error('unreachable');
  });
});

describe('FEN', () => {
  bench('parse starting position', () => {
    parseFen(STARTING_FEN);
  });

  bench('parse Kiwipete', () => {
    parseFen(KIWIPETE_FEN);
  });

  const position = startingPosition();
  bench('format starting position', () => {
    formatFen(position);
  });
});
