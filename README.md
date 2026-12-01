[![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/filthymal/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/filthymal/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# Two-Phase Rubik's Cube Solver

An original implementation of Kociemba's two-phase algorithm, written from
scratch in plain JavaScript for make.fun's "Build the best Rubik's Cube
solver" bounty. `main.ts` reads one scrambled cube per directory from the
input folder (54 facelets in Kociemba's order: U, R, F, D, L, B) and writes a
solving move string to the matching output directory.

## How it works

- The cube lives in the cubie model: corner and edge permutations plus
  orientations.
- Phase 1 brings twist, flip and the slice edges into the
  `<U, D, R2, F2, L2, B2>` subgroup; phase 2 finishes the cube inside it.
- Both phases are IDA* searches over coordinate move tables, guided by BFS
  pruning tables the program builds for itself at startup (slice–flip,
  slice–twist and twist–flip for phase 1; slice–corner and slice–edge for
  phase 2). Nothing is downloaded or read from outside the repository.
- On top of the plain search, an improvement loop walks phase-1 depths and
  tries many phase-1 endpoints, keeping any completion that shortens the
  incumbent solution; the whole search is then repeated on the inverse cube
  and the shorter of the two answers wins.
- All search budgets are node counts, never wall-clock time, so two runs on
  the same cubes produce byte-identical output.

On the kit's practice set the solver averages about 19 moves per cube, below
the house two-phase baseline's 21–22.

## Run it locally

```
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Requires Node 22 or later. No dependencies.
