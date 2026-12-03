# Gridlock — Nonogram Solver

[![nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Arifpratama19/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Arifpratama19/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

Entry for the [nonogram-solver-01-run-20261202](https://make.fun/bounty/nonogram-solver-01-run-20261202)
bounty on [make.fun](https://make.fun): build the best nonogram solver —
one program that answers every nonogram in a set of 10 with a grid that
satisfies every row and column clue.

## What it is

`main.ts` (Node 22, no dependencies, standard library only) is a
self-contained nonogram solver, written from scratch for this bounty.
It reads `/input/<id>/puzzle.txt` (width and height, then the block
lengths of every row top to bottom and every column left to right) and
writes `/output/<id>/solution.txt` (`#` filled, `.` empty, one line
per row).

- **Exact line solver:** prefix/suffix DP over clue-block placements,
  with placement counting, forced cells, and per-cell marginals.
- **Propagation:** queue-driven, to a fixed point, across rows and
  columns after every decision.
- **Search:** cell DFS with trail-based undo, guided by loopy belief
  propagation (damped, 25 iterations) for branch and value ordering
  on medium instances — the most-confident cell first.
- **Budgets by size, never by the clock:** node caps scaled to the
  grid size, so the two graded executions are byte-identical.
  A best-effort valid grid is always written, even for an unsolved
  instance.
- **Deterministic:** no randomness, no wall-clock reads, no
  environment-based variation.

## Practice score

Practice set (kit): **500,000** — 5 of 10 instances solved
(i001–i004, i006), vs the house baseline line-guess 1.0.0 at 200,000.
Grade-local wall time ~10 s of the 60 s budget, both executions.
