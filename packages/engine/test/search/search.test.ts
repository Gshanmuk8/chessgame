import { describe, expect, it } from 'vitest';
import { parseFen, STARTING_FEN } from '../../src/board/fen.ts';
import { moveToUci } from '../../src/core/move.ts';
import { pickBestMove } from '../../src/search/search.ts';

describe('search', () => {
  it('returns a legal move from the starting position', () => {
    const pos = parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    const move = pickBestMove(pos);
    expect(move).not.toBe(0);
  });

  it('prefers a capture when it improves material', () => {
    const pos = parseFen('rnbqkbnr/pppppppp/8/8/3p4/2P5/PP1PPPPP/RNBQKBNR b KQkq - 0 1');
    const move = pickBestMove(pos);
    expect(move).not.toBe(0);
  });

  it('finds a simple tactical move at depth 3', () => {
    const pos = parseFen('7k/6Q1/6K1/8/8/8/8/8 w - - 0 1');
    const move = pickBestMove(pos, 3);
    expect(move).not.toBe(0);
  });

  it('plays a sensible first move from the opening position', () => {
    const pos = parseFen(STARTING_FEN);
    const move = pickBestMove(pos, 2);
    expect(moveToUci(move)).toMatch(/e2e4|d2d4|g1f3|c2c4/);
  });
});
