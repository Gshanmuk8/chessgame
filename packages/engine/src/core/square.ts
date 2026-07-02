/**
 * Square indexing.
 *
 * Squares use little-endian rank-file mapping (LERF): a1 = 0, b1 = 1, …,
 * h1 = 7, a2 = 8, …, h8 = 63. This is the standard mapping for bitboard
 * engines: bit `n` of a bitboard corresponds to square `n`, so "north" is a
 * left shift by 8. Files and ranks are 0-based (file 0 = 'a', rank 0 = '1').
 */

export type Square = number;
export type File = number;
export type Rank = number;

export const SQUARE_COUNT = 64;

/** Sentinel for "no square" (e.g. no en-passant square available). */
export const NO_SQUARE: Square = -1;

export function fileOf(square: Square): File {
  return square & 7;
}

export function rankOf(square: Square): Rank {
  return square >> 3;
}

export function makeSquare(file: File, rank: Rank): Square {
  return (rank << 3) | file;
}

const FILE_CHARS = 'abcdefgh';

/** Algebraic name of a square, e.g. `e4`. Precondition: `0 <= square < 64`. */
export function squareName(square: Square): string {
  return FILE_CHARS.charAt(square & 7) + String((square >> 3) + 1);
}

/** Parse an algebraic square name; returns `null` if malformed. */
export function tryParseSquare(name: string): Square | null {
  if (name.length !== 2) return null;
  const file = name.charCodeAt(0) - 97; // 'a'
  const rank = name.charCodeAt(1) - 49; // '1'
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return makeSquare(file, rank);
}

/** Parse an algebraic square name; throws on malformed input. */
export function parseSquare(name: string): Square {
  const square = tryParseSquare(name);
  if (square === null) throw new Error(`Invalid square name: "${name}"`);
  return square;
}

/** Named square constants for readable code and tests. */
export const SQ = {
  A1: 0, B1: 1, C1: 2, D1: 3, E1: 4, F1: 5, G1: 6, H1: 7,
  A2: 8, B2: 9, C2: 10, D2: 11, E2: 12, F2: 13, G2: 14, H2: 15,
  A3: 16, B3: 17, C3: 18, D3: 19, E3: 20, F3: 21, G3: 22, H3: 23,
  A4: 24, B4: 25, C4: 26, D4: 27, E4: 28, F4: 29, G4: 30, H4: 31,
  A5: 32, B5: 33, C5: 34, D5: 35, E5: 36, F5: 37, G5: 38, H5: 39,
  A6: 40, B6: 41, C6: 42, D6: 43, E6: 44, F6: 45, G6: 46, H6: 47,
  A7: 48, B7: 49, C7: 50, D7: 51, E7: 52, F7: 53, G7: 54, H7: 55,
  A8: 56, B8: 57, C8: 58, D8: 59, E8: 60, F8: 61, G8: 62, H8: 63,
} as const;
