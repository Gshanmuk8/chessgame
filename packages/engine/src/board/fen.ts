/**
 * FEN (Forsyth–Edwards Notation) import and export.
 *
 * Parsing is strict by design: a malformed or semantically impossible FEN
 * throws {@link FenError} with a message naming the exact problem, rather
 * than producing a corrupt `Position` that fails mysteriously deep inside
 * move generation. Validated invariants beyond raw syntax:
 *
 * - exactly one king per side,
 * - no pawns on the 1st or 8th rank,
 * - castling rights consistent with king/rook placement,
 * - en-passant square on the correct rank for the side to move, with the
 *   just-double-pushed pawn actually present.
 *
 * The halfmove clock and fullmove number may be omitted (4- or 5-field FENs
 * are common in EPD files and test suites) and default to `0` / `1`.
 */

import { Position, CastlingRights } from './position.ts';
import { popCount } from './bitboard.ts';
import {
  Color,
  Piece,
  PieceType,
  charToPiece,
  pieceToChar,
  pieceTypeOf,
} from '../core/types.ts';
import {
  NO_SQUARE,
  SQ,
  makeSquare,
  rankOf,
  squareName,
  tryParseSquare,
  type Square,
} from '../core/square.ts';

export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export class FenError extends Error {
  readonly fen: string;

  constructor(message: string, fen: string) {
    super(`Invalid FEN: ${message} (in "${fen}")`);
    this.name = 'FenError';
    this.fen = fen;
  }
}

/** Parse a FEN string into a new {@link Position}. Throws {@link FenError}. */
export function parseFen(fen: string): Position {
  const fields = fen.trim().split(/\s+/);
  if (fields.length < 4 || fields.length > 6) {
    throw new FenError(`expected 4 to 6 fields, got ${fields.length}`, fen);
  }

  const position = new Position();
  parsePlacement(position, fields[0]!, fen);
  position.sideToMove = parseSideToMove(fields[1]!, fen);
  position.castlingRights = parseCastling(position, fields[2]!, fen);
  position.epSquare = parseEpSquare(position, fields[3]!, fen);
  position.halfmoveClock = parseClock(fields[4], 'halfmove clock', 0, fen);
  position.fullmoveNumber = parseClock(fields[5], 'fullmove number', 1, fen);
  return position;
}

function parsePlacement(position: Position, placement: string, fen: string): void {
  const ranks = placement.split('/');
  if (ranks.length !== 8) {
    throw new FenError(`piece placement has ${ranks.length} ranks, expected 8`, fen);
  }

  for (let i = 0; i < 8; i++) {
    const rank = 7 - i; // FEN lists rank 8 first
    let file = 0;
    let previousWasDigit = false;

    for (const ch of ranks[i]!) {
      if (ch >= '1' && ch <= '8') {
        if (previousWasDigit) {
          throw new FenError(`consecutive digits in rank ${rank + 1}`, fen);
        }
        previousWasDigit = true;
        file += ch.charCodeAt(0) - 48;
      } else {
        previousWasDigit = false;
        const piece = charToPiece(ch);
        if (piece === null) {
          throw new FenError(`invalid piece character '${ch}' in rank ${rank + 1}`, fen);
        }
        if (file > 7) {
          throw new FenError(`rank ${rank + 1} describes more than 8 squares`, fen);
        }
        if (pieceTypeOf(piece) === PieceType.Pawn && (rank === 0 || rank === 7)) {
          throw new FenError(`pawn on back rank at ${squareName(makeSquare(file, rank))}`, fen);
        }
        position.setPiece(makeSquare(file, rank), piece);
        file++;
      }
    }
    if (file !== 8) {
      throw new FenError(`rank ${rank + 1} describes ${file} squares, expected 8`, fen);
    }
  }

  for (const color of [Color.White, Color.Black]) {
    const kingCount = popCount(position.pieces(color, PieceType.King));
    if (kingCount !== 1) {
      const name = color === Color.White ? 'white' : 'black';
      throw new FenError(`expected exactly one ${name} king, found ${kingCount}`, fen);
    }
  }
}

function parseSideToMove(field: string, fen: string): Color {
  if (field === 'w') return Color.White;
  if (field === 'b') return Color.Black;
  throw new FenError(`side to move must be 'w' or 'b', got '${field}'`, fen);
}

/** (flag, king home square, rook home square, FEN letter) per right. */
const CASTLING_SPECS: readonly [number, Square, Square, string][] = [
  [CastlingRights.WhiteKingside, SQ.E1, SQ.H1, 'K'],
  [CastlingRights.WhiteQueenside, SQ.E1, SQ.A1, 'Q'],
  [CastlingRights.BlackKingside, SQ.E8, SQ.H8, 'k'],
  [CastlingRights.BlackQueenside, SQ.E8, SQ.A8, 'q'],
];

function parseCastling(position: Position, field: string, fen: string): number {
  if (field === '-') return CastlingRights.None;
  if (field.length === 0 || !/^K?Q?k?q?$/.test(field)) {
    throw new FenError(`castling field must be '-' or an ordered subset of 'KQkq', got '${field}'`, fen);
  }

  let rights = CastlingRights.None;
  for (const [flag, kingHome, rookHome, letter] of CASTLING_SPECS) {
    if (!field.includes(letter)) continue;
    const isWhite = flag === CastlingRights.WhiteKingside || flag === CastlingRights.WhiteQueenside;
    const king = isWhite ? Piece.WhiteKing : Piece.BlackKing;
    const rook = isWhite ? Piece.WhiteRook : Piece.BlackRook;
    if (position.pieceOn(kingHome) !== king || position.pieceOn(rookHome) !== rook) {
      throw new FenError(
        `castling right '${letter}' requires '${pieceToChar(king)}' on ${squareName(kingHome)} ` +
          `and '${pieceToChar(rook)}' on ${squareName(rookHome)}`,
        fen,
      );
    }
    rights |= flag;
  }
  return rights;
}

function parseEpSquare(position: Position, field: string, fen: string): Square {
  if (field === '-') return NO_SQUARE;

  const square = tryParseSquare(field);
  if (square === null) {
    throw new FenError(`en-passant field must be '-' or a square, got '${field}'`, fen);
  }

  const expectedRank = position.sideToMove === Color.White ? 5 : 2;
  if (rankOf(square) !== expectedRank) {
    throw new FenError(
      `en-passant square ${field} must be on rank ${expectedRank + 1} when ` +
        `${position.sideToMove === Color.White ? 'White' : 'Black'} is to move`,
      fen,
    );
  }

  // The ep square sits behind the just-double-pushed pawn, so that pawn must
  // stand one rank toward the board center: black pawn south of an e6-style
  // square when White moves, white pawn north of an e3-style square when
  // Black moves.
  const movedPawn = position.sideToMove === Color.White ? Piece.BlackPawn : Piece.WhitePawn;
  const pawnSquare = position.sideToMove === Color.White ? square - 8 : square + 8;
  if (position.pieceOn(pawnSquare) !== movedPawn) {
    throw new FenError(
      `en-passant square ${field} requires a ${
        position.sideToMove === Color.White ? 'black' : 'white'
      } pawn on ${squareName(pawnSquare)}`,
      fen,
    );
  }
  return square;
}

function parseClock(
  field: string | undefined,
  label: string,
  minimum: number,
  fen: string,
): number {
  if (field === undefined) return minimum;
  if (!/^\d+$/.test(field)) {
    throw new FenError(`${label} must be a non-negative integer, got '${field}'`, fen);
  }
  const value = Number(field);
  if (value < minimum) {
    throw new FenError(`${label} must be at least ${minimum}, got ${value}`, fen);
  }
  return value;
}

/** Serialize a {@link Position} to a full 6-field FEN string. */
export function formatFen(position: Position): string {
  const ranks: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let rankStr = '';
    let emptyRun = 0;
    for (let file = 0; file < 8; file++) {
      const piece = position.pieceOn(makeSquare(file, rank));
      if (piece === Piece.None) {
        emptyRun++;
      } else {
        if (emptyRun > 0) {
          rankStr += String(emptyRun);
          emptyRun = 0;
        }
        rankStr += pieceToChar(piece);
      }
    }
    if (emptyRun > 0) rankStr += String(emptyRun);
    ranks.push(rankStr);
  }

  let castling = '';
  if (position.castlingRights & CastlingRights.WhiteKingside) castling += 'K';
  if (position.castlingRights & CastlingRights.WhiteQueenside) castling += 'Q';
  if (position.castlingRights & CastlingRights.BlackKingside) castling += 'k';
  if (position.castlingRights & CastlingRights.BlackQueenside) castling += 'q';
  if (castling === '') castling = '-';

  return [
    ranks.join('/'),
    position.sideToMove === Color.White ? 'w' : 'b',
    castling,
    position.epSquare === NO_SQUARE ? '-' : squareName(position.epSquare),
    String(position.halfmoveClock),
    String(position.fullmoveNumber),
  ].join(' ');
}

/** A new game's starting position. */
export function startingPosition(): Position {
  return parseFen(STARTING_FEN);
}
