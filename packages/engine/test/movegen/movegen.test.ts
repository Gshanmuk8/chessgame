import { describe, expect, it } from 'vitest';
import {
  MoveList,
  generateMoves,
  inCheck,
  moveToUci,
  parseFen,
  startingPosition,
  type Position,
} from '../../src/index.ts';

function legalUcis(pos: Position): string[] {
  const list = new MoveList();
  generateMoves(pos, list);
  return list.toArray().map(moveToUci).sort();
}

function legalCount(fen: string): number {
  const list = new MoveList();
  generateMoves(parseFen(fen), list);
  return list.length;
}

describe('basic counts', () => {
  it('finds exactly 20 moves in the starting position', () => {
    expect(legalUcis(startingPosition())).toHaveLength(20);
  });

  it('finds 48 moves in Kiwipete', () => {
    expect(
      legalCount('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'),
    ).toBe(48);
  });
});

describe('pins', () => {
  it('gives a pinned knight no moves', () => {
    // Knight d2 pinned to the king on e1 by the bishop on b4... use a rook pin
    // along the e-file instead: Ne2 pinned by re8.
    const fen = '4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1';
    const ucis = legalUcis(parseFen(fen));
    expect(ucis.filter((u) => u.startsWith('e2'))).toEqual([]);
  });

  it('restricts a pinned rook to its pin line', () => {
    // Rook e4 pinned along the e-file by the rook e8.
    const fen = '4r2k/8/8/8/4R3/8/8/4K3 w - - 0 1';
    const ucis = legalUcis(parseFen(fen));
    const rookMoves = ucis.filter((u) => u.startsWith('e4'));
    expect(rookMoves).toEqual(['e4e2', 'e4e3', 'e4e5', 'e4e6', 'e4e7', 'e4e8']);
  });

  it('lets a pinned bishop slide along the pin diagonal only', () => {
    // Bishop d2 pinned by bishop a5 to king e1 (diagonal a5–e1).
    const fen = '7k/8/8/b7/8/8/3B4/4K3 w - - 0 1';
    const ucis = legalUcis(parseFen(fen));
    const bishopMoves = ucis.filter((u) => u.startsWith('d2'));
    expect(bishopMoves).toEqual(['d2a5', 'd2b4', 'd2c3']);
  });

  it('allows a pinned pawn to push along the file it is pinned on', () => {
    // Pawn e3 pinned by rook e8; pushing stays on the pin line, captures leave it.
    const fen = '4r2k/8/8/8/3p1p2/4P3/8/4K3 w - - 0 1';
    const ucis = legalUcis(parseFen(fen));
    const pawnMoves = ucis.filter((u) => u.startsWith('e3'));
    expect(pawnMoves).toEqual(['e3e4']);
  });
});

describe('check evasions', () => {
  it('in double check only king moves are generated', () => {
    // Rook e8 and bishop b4 both check the king on e1.
    const fen = '4r2k/8/8/8/1b6/8/8/RN1QK3 w - - 0 1';
    const pos = parseFen(fen);
    expect(inCheck(pos)).toBe(true);
    const ucis = legalUcis(pos);
    expect(ucis.every((u) => u.startsWith('e1'))).toBe(true);
  });

  it('in single check allows blocking, capturing the checker, or moving the king', () => {
    // Rook e8 checks; Qd1 can block on e2, Nc3 can block on e2, Rh8xe8 impossible…
    const fen = '4r2k/8/8/8/8/2N5/8/3QK3 w - - 0 1';
    const ucis = legalUcis(parseFen(fen));
    expect(ucis).toContain('d1e2'); // block
    expect(ucis).toContain('c3e2'); // block
    expect(ucis).toContain('e1f2'); // king move
    expect(ucis).not.toContain('d1d2'); // irrelevant queen move
  });

  it('a check evasion may not expose the king along the checker ray', () => {
    // King e1 checked by rook e8: e1e2 stays on the ray and remains illegal.
    const fen = '4r2k/8/8/8/8/8/8/4K3 w - - 0 1';
    const ucis = legalUcis(parseFen(fen));
    expect(ucis).not.toContain('e1e2');
    expect(ucis).toContain('e1d1');
    expect(ucis).toContain('e1f2');
  });
});

describe('castling legality', () => {
  const BASE = 'r3k2r/8/8/8/8/8/8/R3K2R';

  it('generates both castles when unobstructed and safe', () => {
    const ucis = legalUcis(parseFen(`${BASE} w KQkq - 0 1`));
    expect(ucis).toContain('e1g1');
    expect(ucis).toContain('e1c1');
  });

  it('respects missing rights', () => {
    const ucis = legalUcis(parseFen(`${BASE} w Qkq - 0 1`));
    expect(ucis).not.toContain('e1g1');
    expect(ucis).toContain('e1c1');
  });

  it('blocks castling through an attacked square', () => {
    // Black rook on f8 attacks f1: kingside illegal, queenside fine.
    const ucis = legalUcis(parseFen('r4r2/4k3/8/8/8/8/8/R3K2R w KQ - 0 1'));
    expect(ucis).not.toContain('e1g1');
    expect(ucis).toContain('e1c1');
  });

  it('allows queenside castling when only b1 is attacked', () => {
    // b1 may be attacked (the rook passes, not the king): knight a3 hits b1.
    const ucis = legalUcis(parseFen('4k3/8/8/8/8/n7/8/R3K3 w Q - 0 1'));
    expect(ucis).toContain('e1c1');
  });

  it('forbids castling while in check', () => {
    const ucis = legalUcis(parseFen('4k3/8/8/8/8/4r3/8/R3K2R w KQ - 0 1'));
    expect(ucis).not.toContain('e1g1');
    expect(ucis).not.toContain('e1c1');
  });

  it('blocks castling through occupied squares', () => {
    const ucis = legalUcis(parseFen('4k3/8/8/8/8/8/8/RN2K1NR w KQ - 0 1'));
    expect(ucis).not.toContain('e1g1');
    expect(ucis).not.toContain('e1c1');
  });
});

describe('en passant legality', () => {
  it('forbids ep when it exposes the king along the shared rank', () => {
    // After exd3 both pawns leave rank 4 and the h4 queen skewers the a4 king.
    const fen = '8/8/8/8/k2pP2Q/8/8/4K3 b - e3 0 1';
    const ucis = legalUcis(parseFen(fen));
    expect(ucis).not.toContain('d4e3');
  });

  it('allows ep when no discovered attack exists', () => {
    const fen = '7k/8/8/8/3pP3/8/8/4K3 b - e3 0 1';
    const ucis = legalUcis(parseFen(fen));
    expect(ucis).toContain('d4e3');
  });

  it('allows ep as the only evasion of a pawn check', () => {
    // White pawn just double-pushed to g4 giving check to the h4-adjacent king…
    // Use the classic: black king h4, white pawn g2-g4 gives check; hxg3 ep escapes.
    const fen = '7k/8/8/8/6pP/8/8/K7 b - h3 0 1';
    const pos = parseFen(fen);
    const ucis = legalUcis(pos);
    expect(ucis).toContain('g4h3');
  });
});

describe('promotions', () => {
  it('generates all four promotion pieces per target', () => {
    const ucis = legalUcis(parseFen('3n4/4P3/8/8/8/8/k7/4K3 w - - 0 1'));
    // Push e8 and capture d8, four pieces each.
    for (const suffix of ['q', 'r', 'b', 'n']) {
      expect(ucis).toContain(`e7e8${suffix}`);
      expect(ucis).toContain(`e7d8${suffix}`);
    }
  });
});

describe('terminal positions', () => {
  it('generates zero moves in checkmate', () => {
    // Back-rank mate: Ra8#.
    const pos = parseFen('R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1');
    expect(inCheck(pos)).toBe(true);
    expect(legalUcis(pos)).toHaveLength(0);
  });

  it('generates zero moves in stalemate', () => {
    const pos = parseFen('k7/8/1Q6/8/8/8/8/7K b - - 0 1');
    expect(inCheck(pos)).toBe(false);
    expect(legalUcis(pos)).toHaveLength(0);
  });
});
