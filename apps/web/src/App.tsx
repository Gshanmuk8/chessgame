import { useMemo, useState } from 'react';
import { parseFen, STARTING_FEN } from '../../../packages/engine/src/board/fen.ts';
import { generateMoves, MoveList } from '../../../packages/engine/src/movegen/movegen.ts';
import { moveFrom, moveTo, moveToUci } from '../../../packages/engine/src/core/move.ts';
import { makeSquare } from '../../../packages/engine/src/core/square.ts';
import { Piece } from '../../../packages/engine/src/core/types.ts';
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

function App() {
  const [position, setPosition] = useState(() => parseFen(STARTING_FEN));
  const [selected, setSelected] = useState<number | null>(null);
  const [message, setMessage] = useState('White to move');

  const board = useMemo(() => Array.from({ length: 64 }, (_, i) => position.board[i] as number), [position]);

  const boardIndex = (row: number, col: number) => makeSquare(col, 7 - row);

  const playEngineMove = (currentPos: typeof position) => {
    const move = pickBestMove(currentPos, 2);
    if (move === 0) return;
    const next = currentPos.clone();
    next.makeMove(move);
    setPosition(next);
    setMessage(`Engine played ${moveToUci(move)}`);
  };

  const handleSquareClick = (index: number) => {
    if (selected === null) {
      if (position.board[index] !== Piece.None) {
        setSelected(index);
        setMessage('Select a destination square');
      }
      return;
    }

    if (selected === index) {
      setSelected(null);
      setMessage('Selection cleared');
      return;
    }

    const list = new MoveList();
    generateMoves(position, list);
    const legalMove = list.toArray().find((move) => moveFrom(move) === selected && moveTo(move) === index);

    if (legalMove) {
      const next = position.clone();
      next.makeMove(legalMove);
      setPosition(next);
      setSelected(null);
      setMessage(`You played ${moveToUci(legalMove)}`);
      window.setTimeout(() => playEngineMove(next), 220);
      return;
    }

    if (position.board[index] !== Piece.None) {
      setSelected(index);
      setMessage('Select a destination square');
      return;
    }

    setSelected(null);
    setMessage('Illegal move');
  };

  return (
    <div className="app-shell">
      <div className="hero-card">
        <div className="title-row">
          <div>
            <p className="eyebrow">Epic chess UI</p>
            <h1>Play and watch the engine think</h1>
          </div>
          <button className="engine-btn" onClick={() => playEngineMove(position)}>
            Engine move
          </button>
        </div>

        <div className="status-row">
          <span>{message}</span>
          <span>{position.sideToMove === 0 ? 'White' : 'Black'} to move</span>
        </div>

        <div className="board-grid">
          {Array.from({ length: 8 }, (_, row) =>
            Array.from({ length: 8 }, (_, col) => {
              const index = boardIndex(row, col);
              const piece = board[index]!;
              const isDark = (row + col) % 2 === 1;
              const isSelected = selected === index;
              return (
                <button
                  key={index}
                  className={`square ${isDark ? 'dark' : 'light'} ${isSelected ? 'selected' : ''}`}
                  onClick={() => handleSquareClick(index)}
                >
                  <span className="piece">{pieceChars[piece] ?? ''}</span>
                </button>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
