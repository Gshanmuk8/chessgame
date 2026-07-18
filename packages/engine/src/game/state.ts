import { Position } from '../board/position.ts';
import { generateMoves, MoveList } from '../movegen/movegen.ts';
import { inCheck } from '../movegen/attacks.ts';
import { Color, Piece, PieceType, pieceColorOf, pieceTypeOf } from '../core/types.ts';

export const GameResult = {
  Ongoing: 0,
  Checkmate: 1,
  Stalemate: 2,
  Draw: 3,
} as const;

export type GameResult = (typeof GameResult)[keyof typeof GameResult];

/**
 * A stable string key for a position's repetition-relevant state (piece
 * placement, side to move, castling rights, en-passant square). Two positions
 * with the same signature are the same position for threefold-repetition
 * purposes. Exported so callers can maintain a repetition history to pass into
 * {@link gameResult}.
 */
export function positionSignature(pos: Position): string {
  const pieces: string[] = [];
  for (let i = 0; i < pos.board.length; i++) {
    const piece = pos.board[i]!;
    if (piece !== Piece.None) {
      pieces.push(`${i}:${piece}`);
    }
  }
  return [
    pieces.join(','),
    `side:${pos.sideToMove}`,
    `castling:${pos.castlingRights}`,
    `ep:${pos.epSquare}`,
  ].join('|');
}

function isInsufficientMaterial(pos: Position): boolean {
  const board = pos.board;
  let whiteBishops = 0;
  let blackBishops = 0;
  let whiteKnights = 0;
  let blackKnights = 0;
  const whiteBishopSquares: number[] = [];
  const blackBishopSquares: number[] = [];

  for (let i = 0; i < board.length; i++) {
    const rawPiece = board[i]!;
    if (rawPiece === Piece.None) continue;

    const piece = rawPiece as Piece;
    const type = pieceTypeOf(piece);
    if (type === PieceType.Pawn || type === PieceType.Rook || type === PieceType.Queen) {
      return false;
    }

    if (type === PieceType.Bishop) {
      if (pieceColorOf(piece) === Color.White) {
        whiteBishops++;
        whiteBishopSquares.push(i);
      } else {
        blackBishops++;
        blackBishopSquares.push(i);
      }
    } else if (type === PieceType.Knight) {
      if (pieceColorOf(piece) === Color.White) whiteKnights++;
      else blackKnights++;
    }
  }

  if (whiteBishops + whiteKnights + blackBishops + blackKnights > 2) return false;
  if (whiteBishops + whiteKnights > 1 || blackBishops + blackKnights > 1) return false;

  if (whiteBishops === 0 && blackBishops === 0 && whiteKnights === 0 && blackKnights === 0) {
    return true;
  }

  if (whiteBishops === 1 && blackBishops === 0 && whiteKnights === 0 && blackKnights === 0) {
    return true;
  }

  if (whiteBishops === 0 && blackBishops === 1 && whiteKnights === 0 && blackKnights === 0) {
    return true;
  }

  if (whiteKnights === 1 && blackKnights === 0 && whiteBishops === 0 && blackBishops === 0) {
    return true;
  }

  if (whiteKnights === 0 && blackKnights === 1 && whiteBishops === 0 && blackBishops === 0) {
    return true;
  }

  if (whiteBishops === 1 && blackBishops === 1) {
    const whiteSquare = whiteBishopSquares[0]!;
    const blackSquare = blackBishopSquares[0]!;
    const whiteDark = ((whiteSquare >> 3) + (whiteSquare & 7)) % 2 === 1;
    const blackDark = ((blackSquare >> 3) + (blackSquare & 7)) % 2 === 1;
    return whiteDark === blackDark;
  }

  return false;
}

export function gameResult(pos: Position, history: string[] = []): GameResult {
  if (pos.halfmoveClock >= 100 || isInsufficientMaterial(pos)) {
    return GameResult.Draw;
  }

  const key = positionSignature(pos);
  const reps = history.filter((entry) => entry === key).length;
  if (reps >= 2) {
    return GameResult.Draw;
  }

  const list = new MoveList();
  generateMoves(pos, list);

  if (list.length === 0) {
    return inCheck(pos) ? GameResult.Checkmate : GameResult.Stalemate;
  }

  return GameResult.Ongoing;
}
