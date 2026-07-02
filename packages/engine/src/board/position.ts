/**
 * Board position state and move making.
 *
 * `Position` is a structure-of-arrays: all 64-bit bitboards live as 32-bit
 * halves in two flat `Int32Array`s (`bbLo`/`bbHi`), indexed by piece
 * (0–11) plus three occupancy slots ({@link BB_WHITE}, {@link BB_BLACK},
 * {@link BB_ALL}). A redundant `Int8Array` mailbox answers "which piece is on
 * square X?" in O(1). This layout allocates nothing during make/unmake and
 * keeps the hot state in three contiguous buffers.
 *
 * Two mutation tiers:
 * - `setPiece`/`removePiece` — validating, throwing; for setup code (FEN,
 *   editors, tests). Never called during search.
 * - `makeMove`/`unmakeMove` — unchecked, allocation-free; undo information
 *   is pushed onto a preallocated typed-array stack. Correctness is enforced
 *   by the perft suite, not by runtime checks.
 *
 * Cold accessors (`bb()`, `pieces()`, `occupied()`) assemble `bigint`
 * bitboards on demand for the boundary layer (FEN, tests, UI); hot code reads
 * `bbLo`/`bbHi` directly.
 */

import { type Bitboard } from './bitboard.ts';
import { SQ_LO, SQ_HI, ctz32, toBigint } from './bits.ts';
import { PAWN_ATT_LO, PAWN_ATT_HI } from './tables.ts';
import {
  Color,
  Piece,
  PieceType,
  makePiece,
  pieceTypeOf,
  pieceToChar,
} from '../core/types.ts';
import { NO_SQUARE, SQ, squareName, type Square } from '../core/square.ts';
import { MoveFlag, type Move } from '../core/move.ts';

/** Castling rights bit flags. */
export const CastlingRights = {
  None: 0,
  WhiteKingside: 1,
  WhiteQueenside: 2,
  BlackKingside: 4,
  BlackQueenside: 8,
  All: 15,
} as const;

/** `bbLo`/`bbHi` index of white / black / total occupancy. */
export const BB_WHITE = 12;
export const BB_BLACK = 13;
export const BB_ALL = 14;
const BB_COUNT = 15;

/**
 * Castling-right mask per square: rights survive a move only if neither its
 * origin nor destination touches the relevant king/rook home square. Handles
 * king moves, rook moves and rook captures uniformly via
 * `rights &= MASK[from] & MASK[to]`.
 */
const CASTLE_MASK = buildCastleMask();

function buildCastleMask(): Int8Array {
  const mask = new Int8Array(64).fill(CastlingRights.All);
  mask[SQ.A1] = CastlingRights.All & ~CastlingRights.WhiteQueenside;
  mask[SQ.H1] = CastlingRights.All & ~CastlingRights.WhiteKingside;
  mask[SQ.E1] = CastlingRights.All & ~(CastlingRights.WhiteKingside | CastlingRights.WhiteQueenside);
  mask[SQ.A8] = CastlingRights.All & ~CastlingRights.BlackQueenside;
  mask[SQ.H8] = CastlingRights.All & ~CastlingRights.BlackKingside;
  mask[SQ.E8] = CastlingRights.All & ~(CastlingRights.BlackKingside | CastlingRights.BlackQueenside);
  return mask;
}

const INITIAL_UNDO_CAPACITY = 256;

export class Position {
  /** Lo halves of the 15 bitboards (12 pieces + 3 occupancy). */
  readonly bbLo = new Int32Array(BB_COUNT);
  /** Hi halves of the 15 bitboards. */
  readonly bbHi = new Int32Array(BB_COUNT);
  /** Mailbox: piece on each square, `Piece.None` when empty. */
  readonly board = new Int8Array(64).fill(Piece.None);

  sideToMove: Color = Color.White;
  /** Bitwise OR of {@link CastlingRights} flags. */
  castlingRights: number = CastlingRights.None;
  /** En-passant target square, or `NO_SQUARE`. */
  epSquare: Square = NO_SQUARE;
  /** Halfmoves since the last capture or pawn move (fifty-move rule). */
  halfmoveClock = 0;
  /** 1-based, incremented after Black's move. */
  fullmoveNumber = 1;

  /** Number of moves currently made and not yet unmade. */
  private ply = 0;
  private undoCastling = new Int8Array(INITIAL_UNDO_CAPACITY);
  private undoEp = new Int8Array(INITIAL_UNDO_CAPACITY);
  private undoCaptured = new Int8Array(INITIAL_UNDO_CAPACITY);
  private undoHalfmove = new Int32Array(INITIAL_UNDO_CAPACITY);

  // -------------------------------------------------------------------------
  // Read access
  // -------------------------------------------------------------------------

  /** Piece on a square (`Piece.None` when empty). */
  pieceOn(square: Square): Piece {
    return this.board[square] as Piece;
  }

  /** Assembled `bigint` bitboard for any board index (cold path). */
  bb(index: number): Bitboard {
    return toBigint(this.bbLo[index]!, this.bbHi[index]!);
  }

  /** Bitboard of one colored piece, e.g. all white rooks (cold path). */
  pieces(color: Color, type: PieceType): Bitboard {
    return this.bb(makePiece(color, type));
  }

  /** Occupancy of both colors (cold path). */
  occupied(): Bitboard {
    return this.bb(BB_ALL);
  }

  /** Occupancy of one color (cold path). */
  occupiedBy(color: Color): Bitboard {
    return this.bb(BB_WHITE + color);
  }

  /** Square of the given color's king, or `NO_SQUARE` on king-less setups. */
  kingSquare(color: Color): Square {
    const king = makePiece(color, PieceType.King);
    const lo = this.bbLo[king]!;
    if (lo !== 0) return ctz32(lo);
    const hi = this.bbHi[king]!;
    return hi !== 0 ? 32 + ctz32(hi) : NO_SQUARE;
  }

  // -------------------------------------------------------------------------
  // Setup-time mutation (validating)
  // -------------------------------------------------------------------------

  /**
   * Place a piece on an empty square. Throws if the square is occupied or the
   * piece is `Piece.None`. Setup/editing use only — never the search path.
   */
  setPiece(square: Square, piece: Piece): void {
    if (piece === Piece.None) {
      throw new Error(`setPiece: cannot place Piece.None on ${squareName(square)}`);
    }
    if (this.board[square] !== Piece.None) {
      throw new Error(
        `setPiece: ${squareName(square)} is already occupied by ` +
          `'${pieceToChar(this.pieceOn(square))}'`,
      );
    }
    this.setPieceUnchecked(square, piece);
  }

  /** Remove and return the piece on a square. Throws if the square is empty. */
  removePiece(square: Square): Piece {
    const piece = this.pieceOn(square);
    if (piece === Piece.None) {
      throw new Error(`removePiece: ${squareName(square)} is empty`);
    }
    this.removePieceUnchecked(square, piece);
    return piece;
  }

  // -------------------------------------------------------------------------
  // Hot-path mutation (unchecked)
  // -------------------------------------------------------------------------

  private setPieceUnchecked(square: Square, piece: Piece): void {
    const lo = SQ_LO[square]!;
    const hi = SQ_HI[square]!;
    this.xorMasks(piece, lo, hi);
    this.board[square] = piece;
  }

  private removePieceUnchecked(square: Square, piece: Piece): void {
    const lo = SQ_LO[square]!;
    const hi = SQ_HI[square]!;
    this.xorMasks(piece, lo, hi);
    this.board[square] = Piece.None;
  }

  private movePieceUnchecked(from: Square, to: Square, piece: Piece): void {
    this.xorMasks(piece, SQ_LO[from]! ^ SQ_LO[to]!, SQ_HI[from]! ^ SQ_HI[to]!);
    this.board[from] = Piece.None;
    this.board[to] = piece;
  }

  /** XOR a square mask into a piece's board, its color occupancy and BB_ALL. */
  private xorMasks(piece: Piece, lo: number, hi: number): void {
    const colorIdx = BB_WHITE + (piece < 6 ? 0 : 1);
    const bbLo = this.bbLo;
    const bbHi = this.bbHi;
    bbLo[piece] = bbLo[piece]! ^ lo;
    bbHi[piece] = bbHi[piece]! ^ hi;
    bbLo[colorIdx] = bbLo[colorIdx]! ^ lo;
    bbHi[colorIdx] = bbHi[colorIdx]! ^ hi;
    bbLo[BB_ALL] = bbLo[BB_ALL]! ^ lo;
    bbHi[BB_ALL] = bbHi[BB_ALL]! ^ hi;
  }

  private growUndo(): void {
    const capacity = this.undoCastling.length * 2;
    const castling = new Int8Array(capacity);
    castling.set(this.undoCastling);
    this.undoCastling = castling;
    const ep = new Int8Array(capacity);
    ep.set(this.undoEp);
    this.undoEp = ep;
    const captured = new Int8Array(capacity);
    captured.set(this.undoCaptured);
    this.undoCaptured = captured;
    const halfmove = new Int32Array(capacity);
    halfmove.set(this.undoHalfmove);
    this.undoHalfmove = halfmove;
  }

  /**
   * Make a move. The move must be legal (or at least pseudo-legal — used by
   * the pseudo-legal perft validator, which unmakes illegal moves
   * immediately). No validation is performed.
   */
  makeMove(move: Move): void {
    const from = move & 63;
    const to = (move >> 6) & 63;
    const flag = (move >> 12) & 15;
    const us = this.sideToMove;
    const them = (us ^ 1) as Color;
    const piece = this.board[from] as Piece;

    if (this.ply === this.undoCastling.length) this.growUndo();
    const undoIdx = this.ply++;
    this.undoCastling[undoIdx] = this.castlingRights;
    this.undoEp[undoIdx] = this.epSquare;
    this.undoHalfmove[undoIdx] = this.halfmoveClock;

    this.epSquare = NO_SQUARE;
    this.halfmoveClock++;
    let captured = Piece.None as Piece;

    if (flag === MoveFlag.Quiet) {
      this.movePieceUnchecked(from, to, piece);
      if (pieceTypeOf(piece) === PieceType.Pawn) this.halfmoveClock = 0;
    } else if (flag === MoveFlag.DoublePawnPush) {
      this.movePieceUnchecked(from, to, piece);
      this.halfmoveClock = 0;
      // X-FEN semantics: record the en-passant square only when an enemy pawn
      // could pseudo-legally capture. Keeps Zobrist keys and repetition
      // detection honest (Milestone 3) without changing move generation.
      const ep = (from + to) >> 1;
      const attIdx = us * 64 + ep;
      const enemyPawn = makePiece(them, PieceType.Pawn);
      if (
        ((PAWN_ATT_LO[attIdx]! & this.bbLo[enemyPawn]!) |
          (PAWN_ATT_HI[attIdx]! & this.bbHi[enemyPawn]!)) !==
        0
      ) {
        this.epSquare = ep;
      }
    } else if (flag === MoveFlag.KingCastle) {
      this.movePieceUnchecked(from, to, piece);
      this.movePieceUnchecked(to + 1, to - 1, makePiece(us, PieceType.Rook));
    } else if (flag === MoveFlag.QueenCastle) {
      this.movePieceUnchecked(from, to, piece);
      this.movePieceUnchecked(to - 2, to + 1, makePiece(us, PieceType.Rook));
    } else if (flag === MoveFlag.Capture) {
      captured = this.board[to] as Piece;
      this.removePieceUnchecked(to, captured);
      this.movePieceUnchecked(from, to, piece);
      this.halfmoveClock = 0;
    } else if (flag === MoveFlag.EnPassant) {
      const capSq = us === Color.White ? to - 8 : to + 8;
      captured = makePiece(them, PieceType.Pawn);
      this.removePieceUnchecked(capSq, captured);
      this.movePieceUnchecked(from, to, piece);
      this.halfmoveClock = 0;
    } else {
      // Promotions (flags 8–15; bit 2 = capture).
      if ((flag & MoveFlag.Capture) !== 0) {
        captured = this.board[to] as Piece;
        this.removePieceUnchecked(to, captured);
      }
      this.removePieceUnchecked(from, piece);
      this.setPieceUnchecked(to, makePiece(us, (PieceType.Knight + (flag & 3)) as PieceType));
      this.halfmoveClock = 0;
    }

    this.undoCaptured[undoIdx] = captured;
    this.castlingRights &= CASTLE_MASK[from]! & CASTLE_MASK[to]!;
    if (us === Color.Black) this.fullmoveNumber++;
    this.sideToMove = them;
  }

  /** Unmake the last made move (which must be `move`). */
  unmakeMove(move: Move): void {
    const from = move & 63;
    const to = (move >> 6) & 63;
    const flag = (move >> 12) & 15;
    const us = (this.sideToMove ^ 1) as Color;
    this.sideToMove = us;
    if (us === Color.Black) this.fullmoveNumber--;

    const undoIdx = --this.ply;
    const captured = this.undoCaptured[undoIdx] as Piece;

    if (flag === MoveFlag.Quiet || flag === MoveFlag.DoublePawnPush) {
      this.movePieceUnchecked(to, from, this.board[to] as Piece);
    } else if (flag === MoveFlag.KingCastle) {
      this.movePieceUnchecked(to, from, this.board[to] as Piece);
      this.movePieceUnchecked(to - 1, to + 1, makePiece(us, PieceType.Rook));
    } else if (flag === MoveFlag.QueenCastle) {
      this.movePieceUnchecked(to, from, this.board[to] as Piece);
      this.movePieceUnchecked(to + 1, to - 2, makePiece(us, PieceType.Rook));
    } else if (flag === MoveFlag.Capture) {
      this.movePieceUnchecked(to, from, this.board[to] as Piece);
      this.setPieceUnchecked(to, captured);
    } else if (flag === MoveFlag.EnPassant) {
      this.movePieceUnchecked(to, from, this.board[to] as Piece);
      this.setPieceUnchecked(us === Color.White ? to - 8 : to + 8, captured);
    } else {
      this.removePieceUnchecked(to, this.board[to] as Piece);
      this.setPieceUnchecked(from, makePiece(us, PieceType.Pawn));
      if ((flag & MoveFlag.Capture) !== 0) this.setPieceUnchecked(to, captured);
    }

    this.castlingRights = this.undoCastling[undoIdx]!;
    this.epSquare = this.undoEp[undoIdx]!;
    this.halfmoveClock = this.undoHalfmove[undoIdx]!;
  }

  // -------------------------------------------------------------------------
  // Copying / debugging
  // -------------------------------------------------------------------------

  /**
   * Deep, independent copy of the current board state. The undo history is
   * *not* copied: a clone starts with an empty make/unmake stack.
   */
  clone(): Position {
    const copy = new Position();
    copy.bbLo.set(this.bbLo);
    copy.bbHi.set(this.bbHi);
    copy.board.set(this.board);
    copy.sideToMove = this.sideToMove;
    copy.castlingRights = this.castlingRights;
    copy.epSquare = this.epSquare;
    copy.halfmoveClock = this.halfmoveClock;
    copy.fullmoveNumber = this.fullmoveNumber;
    return copy;
  }

  /** ASCII diagram (rank 8 at the top) for debugging. */
  toString(): string {
    const lines: string[] = [];
    for (let rank = 7; rank >= 0; rank--) {
      let line = `${rank + 1} `;
      for (let file = 0; file < 8; file++) {
        const piece = this.pieceOn((rank << 3) | file);
        line += piece === Piece.None ? ' .' : ` ${pieceToChar(piece)}`;
      }
      lines.push(line);
    }
    lines.push('   a b c d e f g h');
    return lines.join('\n');
  }
}
