/**
 * Fundamental chess domain types.
 *
 * Colors, piece types and pieces are plain integers rather than enums or
 * objects so they can directly index typed arrays and bitboard tables in the
 * engine's hot paths. Each constant object doubles as a value namespace and a
 * literal union type of the same name.
 */

export const Color = {
  White: 0,
  Black: 1,
} as const;
export type Color = (typeof Color)[keyof typeof Color];

export const COLOR_COUNT = 2;

/** The opposing color. */
export function opposite(color: Color): Color {
  return (color ^ 1) as Color;
}

export const PieceType = {
  Pawn: 0,
  Knight: 1,
  Bishop: 2,
  Rook: 3,
  Queen: 4,
  King: 5,
} as const;
export type PieceType = (typeof PieceType)[keyof typeof PieceType];

export const PIECE_TYPE_COUNT = 6;

/**
 * A colored piece. White pieces occupy 0–5 and black pieces 6–11 so that
 * `piece = color * 6 + type`; `None` (12) marks empty mailbox squares.
 */
export const Piece = {
  WhitePawn: 0,
  WhiteKnight: 1,
  WhiteBishop: 2,
  WhiteRook: 3,
  WhiteQueen: 4,
  WhiteKing: 5,
  BlackPawn: 6,
  BlackKnight: 7,
  BlackBishop: 8,
  BlackRook: 9,
  BlackQueen: 10,
  BlackKing: 11,
  None: 12,
} as const;
export type Piece = (typeof Piece)[keyof typeof Piece];

export const PIECE_COUNT = 12;

export function makePiece(color: Color, type: PieceType): Piece {
  return (color * PIECE_TYPE_COUNT + type) as Piece;
}

/** Color of a piece. Precondition: `piece !== Piece.None`. */
export function pieceColorOf(piece: Piece): Color {
  return piece < PIECE_TYPE_COUNT ? Color.White : Color.Black;
}

/** Type of a piece. Precondition: `piece !== Piece.None`. */
export function pieceTypeOf(piece: Piece): PieceType {
  return (piece < PIECE_TYPE_COUNT ? piece : piece - PIECE_TYPE_COUNT) as PieceType;
}

/** FEN piece characters, indexed by {@link Piece}. */
const PIECE_TO_CHAR = 'PNBRQKpnbrqk';

/**
 * FEN character for a piece (uppercase white, lowercase black).
 * Precondition: `piece !== Piece.None`.
 */
export function pieceToChar(piece: Piece): string {
  return PIECE_TO_CHAR.charAt(piece);
}

/** Parse a FEN piece character; returns `null` for anything unrecognized. */
export function charToPiece(ch: string): Piece | null {
  const index = ch.length === 1 ? PIECE_TO_CHAR.indexOf(ch) : -1;
  return index >= 0 ? (index as Piece) : null;
}
