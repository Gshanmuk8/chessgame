import { useEffect, useMemo, useRef, useState } from 'react';
import { parseFen, STARTING_FEN } from '../../../packages/engine/src/board/fen.ts';
import { generateMoves, MoveList } from '../../../packages/engine/src/movegen/movegen.ts';
import {
  isPromotion,
  moveFrom,
  moveTo,
  moveToUci,
  promotionPieceType,
  type Move,
} from '../../../packages/engine/src/core/move.ts';
import { Position } from '../../../packages/engine/src/board/position.ts';
import { inCheck } from '../../../packages/engine/src/movegen/attacks.ts';
import { makeSquare } from '../../../packages/engine/src/core/square.ts';
import { Color, Piece, PieceType, pieceColorOf } from '../../../packages/engine/src/core/types.ts';
import { gameResult, GameResult, positionSignature } from '../../../packages/engine/src/game/state.ts';
import { pickBestMove } from '../../../packages/engine/src/search/search.ts';

const pieceChars: Record<number, string> = {
  [Piece.WhitePawn]: '♙',
  [Piece.WhiteKnight]: '♘',
  [Piece.WhiteBishop]: '♗',
  [Piece.WhiteRook]: '♖',
  [Piece.WhiteQueen]: '♕',
  [Piece.WhiteKing]: '♔',
  [Piece.BlackPawn]: '♟',
  [Piece.BlackKnight]: '♞',
  [Piece.BlackBishop]: '♝',
  [Piece.BlackRook]: '♜',
  [Piece.BlackQueen]: '♛',
  [Piece.BlackKing]: '♚',
  [Piece.None]: '',
};

/** The human plays White; the engine answers as Black. */
const HUMAN = Color.White;
const ENGINE = Color.Black;
const ENGINE_DEPTH = 3;

const PROMOTION_ORDER: PieceType[] = [
  PieceType.Queen,
  PieceType.Rook,
  PieceType.Bishop,
  PieceType.Knight,
];

function newGamePosition(): Position {
  return parseFen(STARTING_FEN);
}

/** All legal moves for the side to move in `pos`. */
function legalMoves(pos: Position): Move[] {
  const list = new MoveList();
  generateMoves(pos, list);
  return list.toArray();
}

/** A position clone with `move` applied. */
function afterMove(pos: Position, move: Move): Position {
  const next = pos.clone();
  next.makeMove(move);
  return next;
}

interface PendingPromotion {
  from: number;
  to: number;
  /** The four candidate promotion moves (queen, rook, bishop, knight). */
  options: Move[];
}

function App() {
  // The full sequence of positions from the start; the last is the live one.
  const [history, setHistory] = useState<Position[]>(() => [newGamePosition()]);
  const [moves, setMoves] = useState<Move[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState<PendingPromotion | null>(null);
  const [thinking, setThinking] = useState(false);

  const position = history[history.length - 1]!;
  const lastMove = moves.length > 0 ? moves[moves.length - 1]! : null;

  // Repetition history: signatures of every position *before* the live one.
  const repHistory = useMemo(
    () => history.slice(0, -1).map((pos) => positionSignature(pos)),
    [history],
  );

  const result = useMemo(() => gameResult(position, repHistory), [position, repHistory]);
  const gameOver = result !== GameResult.Ongoing;
  const check = useMemo(() => inCheck(position), [position]);

  const legal = useMemo(() => legalMoves(position), [position]);

  // Legal destination squares for the currently selected piece.
  const targets = useMemo(() => {
    if (selected === null) return new Set<number>();
    const set = new Set<number>();
    for (const m of legal) {
      if (moveFrom(m) === selected) set.add(moveTo(m));
    }
    return set;
  }, [legal, selected]);

  const board = useMemo(
    () => Array.from({ length: 64 }, (_, i) => position.board[i] as number),
    [position],
  );

  const boardIndex = (row: number, col: number) => makeSquare(col, 7 - row);

  const humanToMove = position.sideToMove === HUMAN && !gameOver;
  const interactive = humanToMove && !thinking && pending === null;

  const applyMove = (move: Move) => {
    setHistory((h) => [...h, afterMove(h[h.length - 1]!, move)]);
    setMoves((m) => [...m, move]);
    setSelected(null);
    setPending(null);
  };

  // Engine replies whenever it is its turn and the game is still going.
  // A ref guards against firing twice under React strict-mode double effects.
  const enginePending = useRef(false);
  useEffect(() => {
    if (gameOver || position.sideToMove !== ENGINE) return;
    if (enginePending.current) return;
    enginePending.current = true;
    setThinking(true);
    const id = window.setTimeout(() => {
      const move = pickBestMove(position, ENGINE_DEPTH);
      enginePending.current = false;
      setThinking(false);
      if (move !== 0) applyMove(move);
    }, 250);
    return () => {
      window.clearTimeout(id);
      enginePending.current = false;
      setThinking(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position, gameOver]);

  const handleSquareClick = (index: number) => {
    if (!interactive) return;

    const piece = position.board[index] as Piece;
    const isOwnPiece = piece !== Piece.None && pieceColorOf(piece) === HUMAN;

    if (selected === null) {
      if (isOwnPiece) setSelected(index);
      return;
    }

    if (index === selected) {
      setSelected(null);
      return;
    }

    // Every legal move from the selected square to this square. More than one
    // means a pawn promotion, which needs a piece choice.
    const matching = legal.filter((m) => moveFrom(m) === selected && moveTo(m) === index);

    if (matching.length === 0) {
      // Not a legal target: reselect another own piece, or clear.
      setSelected(isOwnPiece ? index : null);
      return;
    }

    if (matching.length === 1 && !isPromotion(matching[0]!)) {
      applyMove(matching[0]!);
      return;
    }

    // Promotion: order the options as Q, R, B, N for the picker.
    const options = PROMOTION_ORDER.map(
      (type) => matching.find((m) => promotionPieceType(m) === type)!,
    );
    setPending({ from: selected, to: index, options });
  };

  const resetGame = () => {
    setHistory([newGamePosition()]);
    setMoves([]);
    setSelected(null);
    setPending(null);
  };

  const undoMove = () => {
    // Step back to the most recent position where it was the human's turn,
    // undoing the engine's reply and the human's move together. White is to
    // move whenever an even number of plies have been played, so the previous
    // human turn sits at the largest even ply count below the current one.
    const played = moves.length;
    if (played === 0) return;
    const targetPly = played % 2 === 0 ? played - 2 : played - 1;
    const keep = Math.max(0, targetPly);
    setHistory((h) => h.slice(0, keep + 1));
    setMoves((m) => m.slice(0, keep));
    setSelected(null);
    setPending(null);
    setThinking(false);
    enginePending.current = false;
  };

  const status = (() => {
    if (result === GameResult.Checkmate) {
      return position.sideToMove === HUMAN ? 'Checkmate — the engine wins' : 'Checkmate — you win!';
    }
    if (result === GameResult.Stalemate) return 'Stalemate — draw';
    if (result === GameResult.Draw) return 'Draw';
    if (thinking) return 'Engine is thinking…';
    const who = position.sideToMove === HUMAN ? 'Your move' : "Engine's move";
    return check ? `${who} — check!` : who;
  })();

  const kingInCheckSquare = check ? position.kingSquare(position.sideToMove) : -1;

  return (
    <div className="app-shell">
      <div className="hero-card">
        <div className="title-row">
          <div>
            <p className="eyebrow">Play chess vs. the engine</p>
            <h1>You are White</h1>
          </div>
          <div className="controls">
            <button className="ghost-btn" onClick={undoMove} disabled={moves.length === 0 || thinking}>
              Undo
            </button>
            <button className="engine-btn" onClick={resetGame}>
              New game
            </button>
          </div>
        </div>

        <div className="status-row">
          <span className={gameOver ? 'status status-over' : 'status'}>{status}</span>
          <span>{lastMove !== null ? `Last: ${moveToUci(lastMove)}` : '—'}</span>
        </div>

        <div className="board-wrap">
          <div className="board-grid">
            {Array.from({ length: 8 }, (_, row) =>
              Array.from({ length: 8 }, (_, col) => {
                const index = boardIndex(row, col);
                const piece = board[index]!;
                const isDark = (row + col) % 2 === 1;
                const isSelected = selected === index;
                const isTarget = targets.has(index);
                const isLast =
                  lastMove !== null && (moveFrom(lastMove) === index || moveTo(lastMove) === index);
                const isCheck = index === kingInCheckSquare;
                const canCapture = isTarget && piece !== Piece.None;
                const classes = [
                  'square',
                  isDark ? 'dark' : 'light',
                  isSelected ? 'selected' : '',
                  isLast ? 'last-move' : '',
                  isCheck ? 'check' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    key={index}
                    className={classes}
                    onClick={() => handleSquareClick(index)}
                    disabled={!interactive}
                  >
                    <span className="piece">{pieceChars[piece] ?? ''}</span>
                    {isTarget && <span className={canCapture ? 'hint hint-capture' : 'hint'} />}
                  </button>
                );
              }),
            )}
          </div>

          {pending && (
            <div className="promo-overlay" onClick={() => setPending(null)}>
              <div className="promo-dialog" onClick={(e) => e.stopPropagation()}>
                <p className="promo-title">Promote to</p>
                <div className="promo-options">
                  {pending.options.map((move) => {
                    const type = promotionPieceType(move);
                    const glyph = pieceChars[Piece.WhiteKnight + (type - PieceType.Knight)]!;
                    return (
                      <button key={move} className="promo-btn" onClick={() => applyMove(move)}>
                        {glyph}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
