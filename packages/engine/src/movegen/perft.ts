/**
 * Perft — the gold-standard correctness oracle for move generation.
 *
 * `perft` counts leaf nodes of the legal move tree. Because `generateMoves`
 * is strictly legal, depth 1 is *bulk-counted* (`list.length`) without
 * making moves — this is also what makes perft an honest benchmark of raw
 * generation speed.
 *
 * `perftSlow` recomputes the same counts through a completely different
 * pipeline (pseudo-legal generation → make → king-attack filter → unmake,
 * no bulk counting), so an agreement between the two on the reference suite
 * means a bug would have to exist twice, in different forms.
 *
 * `perftDivide` splits the count per root move — the standard tool for
 * bisecting a perft mismatch against a known-good engine.
 */

import { Position } from '../board/position.ts';
import { isSquareAttacked } from './attacks.ts';
import { MoveList, generateMoves, generatePseudoLegal } from './movegen.ts';
import { moveToUci, type Move } from '../core/move.ts';
import type { Color } from '../core/types.ts';

/** Per-depth reusable move lists (perft is single-threaded and re-entrant per call tree). */
const POOL: MoveList[] = [];

function listFor(depth: number): MoveList {
  return (POOL[depth] ??= new MoveList());
}

/** Count leaf nodes of the legal move tree to `depth`. */
export function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const list = listFor(depth);
  generateMoves(pos, list);
  if (depth === 1) return list.length;

  let nodes = 0;
  const moves = list.moves;
  const count = list.length;
  for (let i = 0; i < count; i++) {
    const move = moves[i]!;
    pos.makeMove(move);
    nodes += perft(pos, depth - 1);
    pos.unmakeMove(move);
  }
  return nodes;
}

/**
 * Independent perft oracle: pseudo-legal generation filtered by make +
 * king-attack test. Allocates a list per node and never bulk-counts —
 * deliberately shares as little machinery with `perft` as possible.
 */
export function perftSlow(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const list = new MoveList();
  generatePseudoLegal(pos, list);
  const us = pos.sideToMove;
  const them = (us ^ 1) as Color;

  let nodes = 0;
  for (let i = 0; i < list.length; i++) {
    const move = list.get(i);
    pos.makeMove(move);
    if (!isSquareAttacked(pos, pos.kingSquare(us), them)) {
      nodes += perftSlow(pos, depth - 1);
    }
    pos.unmakeMove(move);
  }
  return nodes;
}

/** Per-root-move perft counts (UCI move → subtree count), plus the total. */
export function perftDivide(pos: Position, depth: number): { moves: Map<string, number>; total: number } {
  const list = new MoveList();
  generateMoves(pos, list);
  const result = new Map<string, number>();
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const move: Move = list.get(i);
    pos.makeMove(move);
    const nodes = depth <= 1 ? 1 : perft(pos, depth - 1);
    pos.unmakeMove(move);
    result.set(moveToUci(move), nodes);
    total += nodes;
  }
  return { moves: result, total };
}
