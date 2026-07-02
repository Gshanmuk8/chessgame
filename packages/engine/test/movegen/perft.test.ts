import { describe, expect, it } from 'vitest';
import { parseFen, perft, perftSlow, STARTING_FEN } from '../../src/index.ts';

/**
 * Reference perft values.
 *
 * The first six positions and their counts are the standard suite from the
 * Chess Programming Wiki ("Perft Results"). The remainder are Peter Ellis
 * Jones's targeted regression positions, each constructed to break a
 * specific move-generation rule: illegal en passant (discovered check along
 * a rank or diagonal), en passant as a forced evasion, castling rights vs.
 * castling legality, promotions that give check, underpromotion to block,
 * and double check.
 */
const CPW_SUITE: [name: string, fen: string, depth: number, nodes: number][] = [
  ['startpos d1', STARTING_FEN, 1, 20],
  ['startpos d2', STARTING_FEN, 2, 400],
  ['startpos d3', STARTING_FEN, 3, 8902],
  ['startpos d4', STARTING_FEN, 4, 197281],
  ['startpos d5', STARTING_FEN, 5, 4865609],
  ['kiwipete d1', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 1, 48],
  ['kiwipete d2', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 2, 2039],
  ['kiwipete d3', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['kiwipete d4', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 4, 4085603],
  ['position3 d1', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 1, 14],
  ['position3 d2', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 2, 191],
  ['position3 d3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 3, 2812],
  ['position3 d4', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
  ['position3 d5', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
  ['position3 d6', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 6, 11030083],
  ['position4 d1', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 1, 6],
  ['position4 d2', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 2, 264],
  ['position4 d3', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
  ['position4 d4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
  ['position5 d1', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 1, 44],
  ['position5 d2', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 2, 1486],
  ['position5 d3', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ['position5 d4', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 4, 2103487],
  ['position6 d1', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 1, 46],
  ['position6 d2', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 2, 2079],
  ['position6 d3', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 3, 89890],
  ['position6 d4', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 4, 3894594],
];

const TARGETED_SUITE: [name: string, fen: string, depth: number, nodes: number][] = [
  ['illegal ep move (rank pin)', '3k4/3p4/8/K1P4r/8/8/8/8 b - - 0 1', 6, 1134888],
  ['ep capture gives check', '8/8/4k3/8/2p5/8/B2P2K1/8 w - - 0 1', 6, 1015133],
  ['ep discovered check', '8/8/1k6/2b5/2pP4/8/5K2/8 b - d3 0 1', 6, 1440467],
  ['short castling gives check', '5k2/8/8/8/8/8/8/4K2R w K - 0 1', 6, 661072],
  ['long castling gives check', '3k4/8/8/8/8/8/8/R3K3 w Q - 0 1', 6, 803711],
  ['castling rights vs attacks', 'r3k2r/1b4bq/8/8/8/8/7B/R3K2R w KQkq - 0 1', 4, 1274206],
  ['castling prevented', 'r3k2r/8/3Q4/8/8/5q2/8/R3K2R b KQkq - 0 1', 4, 1720476],
  ['promote out of check', '2K2r2/4P3/8/8/8/8/8/3k4 w - - 0 1', 6, 3821001],
  ['discovered check', '8/8/1P2K3/8/2n5/1q6/8/5k2 b - - 0 1', 5, 1004658],
  ['promote to give check', '4k3/1P6/8/8/8/8/K7/8 w - - 0 1', 6, 217342],
  ['underpromote to block', '8/P1k5/K7/8/8/8/8/8 w - - 0 1', 6, 92683],
  ['self stalemate', 'K1k5/8/P7/8/8/8/8/8 w - - 0 1', 6, 2217],
  ['stalemate & checkmate', '8/k1P5/8/1K6/8/8/8/8 w - - 0 1', 7, 567584],
  ['double check evasions', '8/8/2k5/5q2/5n2/8/5K2/8 b - - 0 1', 4, 23527],
];

describe('perft — CPW reference suite', () => {
  it.each(CPW_SUITE)('%s', (_name, fen, depth, nodes) => {
    expect(perft(parseFen(fen), depth)).toBe(nodes);
  });
});

describe('perft — targeted rule positions (Peter Ellis Jones)', () => {
  it.each(TARGETED_SUITE)('%s', (_name, fen, depth, nodes) => {
    expect(perft(parseFen(fen), depth)).toBe(nodes);
  });
});

describe('perft fast/slow equivalence (independent pipelines agree)', () => {
  const CROSS_CHECK: [string, number][] = [
    [STARTING_FEN, 4],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4],
    ['8/8/1k6/2b5/2pP4/8/5K2/8 b - d3 0 1', 4],
    ['r3k2r/1b4bq/8/8/8/8/7B/R3K2R w KQkq - 0 1', 3],
  ];

  it.each(CROSS_CHECK)('fast === slow for %s at depth %i', (fen, depth) => {
    const fast = perft(parseFen(fen), depth);
    const slow = perftSlow(parseFen(fen), depth);
    expect(fast).toBe(slow);
  });
});
