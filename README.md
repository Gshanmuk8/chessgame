# Chess

A production-quality chess engine and web application, written from scratch in TypeScript.

- **`packages/engine`** — bitboard chess engine: rules, move generation, search, evaluation,
  opening book. Pure TypeScript with zero DOM dependencies; runs in Node and in a Web Worker.
- **`apps/web`** *(Milestone 8)* — React front end: interactive board, play vs. engine,
  analysis mode.

See [`docs/architecture.md`](docs/architecture.md) for the full design and milestone plan.

## Status

| Milestone | Scope | Status |
|---|---|---|
| 1 | Workspace scaffolding, core types, move encoding, bitboards, `Position`, FEN | ✅ done |
| 2 | Legal move generation, make/unmake, perft validation | — |
| 3 | Zobrist hashing, game state & draw rules, SAN/PGN | — |
| 4 | Baseline search (alpha-beta, quiescence) + material/PST evaluation | — |
| 5 | Transposition table, PVS, killers, history, aspiration, null move | — |
| 6 | Full tapered evaluation | — |
| 7 | Opening book, optional tablebase probe | — |
| 8–10 | Web app, engine integration, analysis mode | — |

## Development

Requires Node ≥ 20.11.

```sh
npm install        # install all workspace dependencies
npm test           # run all unit tests
npm run bench      # run performance benchmarks
npm run typecheck  # strict TypeScript across all workspaces
npm run lint       # ESLint (type-checked rules)
npm run format     # Prettier
```
