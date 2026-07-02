import { describe, expect, it } from 'vitest';
import { parseFen } from '../../src/board/fen.ts';
import { GameResult, gameResult } from '../../src/game/state.ts';

describe('game state', () => {
  it('detects checkmate positions', () => {
    const pos = parseFen('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
    expect(gameResult(pos)).toBe(GameResult.Checkmate);
  });

  it('detects the fifty-move draw rule', () => {
    const pos = parseFen('4k3/8/8/8/8/8/8/4K3 w - - 100 1');
    expect(gameResult(pos)).toBe(GameResult.Draw);
  });

  it('detects insufficient material', () => {
    const pos = parseFen('7k/7K/8/8/8/8/8/8 b - - 0 1');
    expect(gameResult(pos)).toBe(GameResult.Draw);
  });

  it('detects a repeated position', () => {
    const pos = parseFen('k7/8/8/8/8/8/8/K7 w - - 0 1');
    const key = 'repeat-key';
    expect(gameResult(pos, [key, key])).toBe(GameResult.Draw);
  });
});
