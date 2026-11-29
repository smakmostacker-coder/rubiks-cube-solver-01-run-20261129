# Rubik's Cube Solver — 29 November 2026

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/smakmostacker-coder/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/smakmostacker-coder/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

Entry for the [make.fun bounty **rubiks-cube-solver-01-run-20261129**](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129): a fast, short-solution 3x3x3 Rubik's Cube solver in plain Node.js, no dependencies.

Practice-set score: **662,198** (house baseline two-phase 1.0.0: 564,967), all 10 instances answered, average solution length 19.6 moves.

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch:

- **Phase 1** drives the cube into the subgroup H = ⟨U, D, R2, F2, L2, B2⟩ (every corner and edge oriented, the four E-slice edges back in the E slice), guided by exact pruning tables on (corner twist, E-slice) and (edge flip, E-slice).
- **Phase 2** solves inside H, guided by pruning tables on (corner permutation, E-slice permutation) and (U/D-edge permutation, E-slice permutation).
- **Search**: iterative deepening over phase-1 depth; every phase-1 solution is followed by a phase-2 search from its lower bound upward. The search keeps the shortest solution it finds instead of stopping at the first one, under a fixed **node budget** (25,000,000 nodes per cube) — never the wall clock — so two runs on the same set write byte-identical answers. A cheap first-solution fallback guarantees no cube is ever left unanswered.
- All move tables and pruning tables are built at startup in ~1.6 s; the whole 10-cube set solves in ~16 s, well inside the 60 s wall budget.

## Layout

- `main.ts` — entry point: reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt`.
- `solver.mjs` — the solver: cubie model, coordinates, tables, search.

Run it locally on the practice set:

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
