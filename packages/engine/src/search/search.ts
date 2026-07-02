import { Position } from '../board/position.ts';
import { formatFen } from '../board/fen.ts';
import { generateMoves, MoveList } from '../movegen/movegen.ts';
import {
  isCapture,
  isCastle,
  isPromotion,
  makeMove,
  MoveFlag,
  moveFlagOf,
  moveFrom,
  moveTo,
  NO_MOVE,
  type Move,
} from '../core/move.ts';
import { SQ } from '../core/square.ts';
import { Color, Piece, PieceType, pieceColorOf, pieceTypeOf } from '../core/types.ts';
import { gameResult, GameResult } from '../game/state.ts';

interface TranspositionEntry {
  depth: number;
  score: number;
}

const transpositionTable = new Map<string, TranspositionEntry>();

const OPENING_BOOK = new Map<string, Move>([
  ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', makeMove(SQ.E2, SQ.E4, MoveFlag.Quiet)],
]);

const MATERIAL_WEIGHTS = {
  [PieceType.Pawn]: 100,
  [PieceType.Knight]: 320,
  [PieceType.Bishop]: 330,
  [PieceType.Rook]: 500,
  [PieceType.Queen]: 900,
  [PieceType.King]: 0,
} as const;

function positionalBonus(type: PieceType, square: number, color: Color): number {
  const rank = Math.floor(square / 8);
  const file = square & 7;
  const rankFromPerspective = color === Color.White ? rank : 7 - rank;
  const fileFromPerspective = color === Color.White ? file : 7 - file;

  switch (type) {
    case PieceType.Pawn: {
      let bonus = 0;
      if (fileFromPerspective === 3 || fileFromPerspective === 4) bonus += 6;
      bonus += rankFromPerspective * 2;
      return bonus;
    }
    case PieceType.Knight: {
      let bonus = 0;
      if ((file === 3 || file === 4) && (rank === 3 || rank === 4)) bonus += 12;
      if ((file === 2 || file === 5) && (rank === 2 || rank === 5)) bonus += 4;
      return bonus;
    }
    case PieceType.Bishop: {
      let bonus = 0;
      if ((file === 3 || file === 4) && (rank === 3 || rank === 4)) bonus += 10;
      return bonus;
    }
    case PieceType.Rook: {
      return rankFromPerspective > 3 ? 2 : 0;
    }
    case PieceType.Queen: {
      return (file === 3 || file === 4) && (rank === 3 || rank === 4) ? 4 : 0;
    }
    case PieceType.King: {
      return rankFromPerspective < 2 ? 4 : 0;
    }
    default:
      return 0;
  }
}

function evaluatePosition(pos: Position): number {
  let score = 0;
  for (let square = 0; square < 64; square++) {
    const rawPiece = pos.board[square];
    if (rawPiece === Piece.None) continue;
    const piece = rawPiece as Piece;
    const type = pieceTypeOf(piece);
    const color = pieceColorOf(piece);
    const weight = MATERIAL_WEIGHTS[type]!;
    const bonus = positionalBonus(type, square, color);
    score += color === Color.White ? weight + bonus : -(weight + bonus);
  }
  return score;
}

function moveOrderingScore(pos: Position, move: Move): number {
  const from = moveFrom(move);
  const to = moveTo(move);
  const piece = pos.board[from] as Piece;
  const target = pos.board[to] as Piece;
  let score = 0;

  if (target !== Piece.None) {
    score += 1000 + (MATERIAL_WEIGHTS[pieceTypeOf(target)] ?? 0) - (MATERIAL_WEIGHTS[pieceTypeOf(piece)] ?? 0);
  }
  if (isPromotion(move)) score += 500;
  if (isCapture(move)) score += 100;
  if (isCastle(move)) score += 50;
  if (moveFlagOf(move) === MoveFlag.DoublePawnPush) score += 20;

  return score;
}

function orderMoves(pos: Position, moves: Move[]): Move[] {
  return moves.slice().sort((a, b) => moveOrderingScore(pos, b) - moveOrderingScore(pos, a));
}

function quiescence(pos: Position, alpha: number, beta: number, depth: number): number {
  if (depth <= 0) return evaluatePosition(pos);

  const standPat = evaluatePosition(pos);
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  const list = new MoveList();
  generateMoves(pos, list);
  const orderedMoves = orderMoves(pos, list.toArray());
  let best = standPat;
  for (let i = 0; i < orderedMoves.length; i++) {
    const move = orderedMoves[i]!;
    pos.makeMove(move);
    const score = -quiescence(pos, -beta, -alpha, depth - 1);
    pos.unmakeMove(move);
    if (score > best) best = score;
    if (best >= beta) break;
    if (best > alpha) alpha = best;
  }
  return best;
}

function negamax(pos: Position, depth: number, alpha: number, beta: number): number {
  const result = gameResult(pos);
  if (result === GameResult.Checkmate) return -100000 + depth;
  if (result === GameResult.Stalemate || result === GameResult.Draw) return 0;
  if (depth === 0) return quiescence(pos, alpha, beta, 2);

  const key = `${pos.sideToMove}:${pos.castlingRights}:${pos.epSquare}:${pos.halfmoveClock}:${pos.board.join(',')}`;
  const entry = transpositionTable.get(key);
  if (entry && entry.depth >= depth) return entry.score;

  const list = new MoveList();
  generateMoves(pos, list);
  const orderedMoves = orderMoves(pos, list.toArray());
  let best = -Infinity;
  for (let i = 0; i < orderedMoves.length; i++) {
    const move = orderedMoves[i]!;
    pos.makeMove(move);
    const score = -negamax(pos, depth - 1, -beta, -alpha);
    pos.unmakeMove(move);
    if (score > best) {
      best = score;
    }
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }

  transpositionTable.set(key, { depth, score: best });
  return best;
}

export function pickBestMove(pos: Position, depth = 3): Move {
  const openingMove = OPENING_BOOK.get(formatFen(pos));
  if (openingMove !== undefined) return openingMove;

  const list = new MoveList();
  generateMoves(pos, list);
  if (list.length === 0) return NO_MOVE;

  const orderedMoves = orderMoves(pos, list.toArray());

  let bestMove = orderedMoves[0]!;
  let bestScore = -Infinity;

  for (let i = 0; i < orderedMoves.length; i++) {
    const move = orderedMoves[i]!;
    pos.makeMove(move);
    const score = -negamax(pos, depth - 1, -Infinity, Infinity);
    pos.unmakeMove(move);

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  return bestMove;
}
