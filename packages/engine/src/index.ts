/**
 * @chess/engine public API.
 *
 * Milestone 2 surface: core types, move encoding, the bigint reference
 * bitboard layer, the 32-bit pair runtime layer, `Position` with
 * make/unmake, FEN import/export, attack computation, legal move generation
 * and perft. Later milestones add game state, search, evaluation, and the
 * opening book.
 */

export * from './core/types.ts';
export * from './core/square.ts';
export * from './core/move.ts';
export * from './board/bitboard.ts';
export * from './board/bits.ts';
export * from './board/tables.ts';
export * from './board/position.ts';
export * from './board/fen.ts';
export * from './movegen/attacks.ts';
export * from './movegen/movegen.ts';
export * from './movegen/perft.ts';
export * from './game/state.ts';
export * from './search/search.ts';
