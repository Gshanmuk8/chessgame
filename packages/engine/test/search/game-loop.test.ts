import { describe, expect, it } from 'vitest';
import { parseFen, STARTING_FEN } from '../../src/board/fen.ts';
import { pickBestMove } from '../../src/search/search.ts';
import { gameResult } from '../../src/game/state.ts';

describe('end-to-end game loop', () => {
  it('plays through a short game from the opening position', () => {
    let pos = parseFen(STARTING_FEN);
    let moves = 0;

    while (moves < 6) {
      const move = pickBestMove(pos, 2);
      expect(move).not.toBe(0);
      pos.makeMove(move);
      if (gameResult(pos) !== 0) break;
      moves++;
    }

    expect(moves).toBeGreaterThan(0);
  });
});
