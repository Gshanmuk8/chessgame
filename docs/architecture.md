# Architecture

Three layers with strict boundaries:

```
apps/web (React UI)  →  Web Worker (engine host)  →  packages/engine (pure TS)
```

The engine never imports DOM APIs; the UI never implements chess rules. They meet only at a
UCI-like message protocol across the worker boundary (`docs/engine-protocol.md`, Milestone 9).

## Engine package layout

| Module | Responsibility |
|---|---|
| `core/` | Domain primitives: colors, pieces, squares, 16-bit move encoding |
| `board/` | Bitboards, `Position` (state + elementary mutations), FEN, Zobrist keys |
| `movegen/` | Attack tables, magic bitboards, legal move generation, perft |
| `game/` | Rules layer: legality, check/mate/draw detection, SAN, PGN, undo/redo |
| `search/` | Negamax/alpha-beta driver, transposition table, move ordering, time management |
| `eval/` | Tapered evaluation: material, PSTs, pawn structure, king safety, mobility |
| `book/` | Polyglot opening book |

## Key representation decisions

**Bitboards in `bigint`, mailbox mirror in `Int8Array`.** Bitboards drive move generation and
evaluation; the mailbox answers "what piece is on square X?" in O(1). Both are updated together
by `Position.setPiece/removePiece` (and by make/unmake from Milestone 2 on). JS `bigint` is
slower than native 64-bit integers, so the hot scalar primitives (`popCount`, `lsb`, `msb`)
split into two 32-bit `number` halves and use `Math.clz32`/SWAR tricks instead of looping over
`bigint` bits. Zobrist keys and the transposition table (Milestone 3+) will use 32-bit number
pairs, never `bigint`. The go/no-go checkpoint for this choice is the Milestone 2 perft
benchmark; the module boundary allows swapping in a 32-bit-pair board representation without
touching search or UI.

**Moves are 16-bit integers** (`from | to << 6 | flag << 12`) with the classic flag layout
(bit 14 = capture, bit 15 = promotion), so move lists live in preallocated `Int16Array`s and
search allocates nothing per node.

**Squares use LERF mapping** (a1 = 0 … h8 = 63): bit *n* of a bitboard is square *n*, north is
`<< 8`.

**FEN parsing is strict.** Structural and semantic validation (one king per side, no pawns on
back ranks, castling rights consistent with piece placement, en-passant square coherent with
side to move and the pushed pawn) happens at the boundary so that a corrupt position can never
enter the engine. Setup-time mutators throw on precondition violations; hot-path code (added in
later milestones) uses unchecked internal operations instead.

## Milestones

1. Scaffolding, core types, move encoding, bitboards, `Position`, FEN ✅
2. Legal move generation (magics, castling, en passant, promotion), make/unmake, perft
3. Zobrist hashing, game state & draw rules, SAN/PGN
4. Baseline search: negamax + alpha-beta, iterative deepening, MVV-LVA, quiescence; material+PST eval
5. Transposition table, PVS, killer/history heuristics, aspiration windows, null move
6. Full tapered evaluation with pawn hash
7. Polyglot opening book; optional Lichess tablebase probe
8. Web app foundation: board UI, drag-and-drop, human vs. human
9. Engine integration via Web Worker: play modes, eval bar, live PV
10. Analysis mode, polish, documentation, final benchmarks
