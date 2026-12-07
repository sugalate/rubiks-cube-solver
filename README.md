# Rubik's Cube Solver — Kociemba Two-Phase

[![competition](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/sugalate/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/sugalate/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver written from scratch in TypeScript for make.fun's
"Build the best Rubik's Cube solver, 6 December 2026" bounty: Herbert
Kociemba's two-phase algorithm with move and pruning tables generated at
startup from a geometric cubie model of the cube. No dependencies; Node 22
stdlib only.

## Run

The entrypoint is `main.ts` at the repository root; the grader mounts the
repository at `/bot` and runs it as `node /bot/main.ts` (Node 22, TypeScript
source only, nothing installed). It follows the competition's instance
contract:

- Input: `$MAKEFUN_INPUT_DIR` (default `/input`) holds one directory per
  instance; each holds `cube.txt`, a 54-letter facelet string in Kociemba
  order (faces U, R, F, D, L, B, nine facelets each).
- Output: for every instance it writes `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt`
  (default `/output`) — one solution as space-separated moves in the
  half-turn metric (e.g. `R U' F2`), where `U`, `U2` and `U'` each count
  as one move.

Local run on the kit's practice set:

    MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts

## How it works

- Phase 1 brings the cube into the G1 subgroup (corners/edges oriented,
  slice edges in the slice) with IDA* over twist/flip/slice coordinates.
- Phase 2 solves inside G1 with IDA* over corner/edge permutation
  coordinates.
- A bounded improvement pass tries alternative phase-1 solutions to shave
  moves off the total.

Search budgets are node counters, never the clock, and there is no
randomness anywhere: two executions on the same set write identical bytes.

## Verified on the practice set

Against the kit's published practice set (10 cubes, scrambles of 16–18
moves), scored with the competition's own checker
(200 + 800·min(1, par/moves)² per cube, par = scramble length − 2):

- This solver: **10/10 solved, score 640,600** of 1,000,000, ~4 s for the
  set (limit 60 s), byte-identical output across runs.
- House baseline (make.fun's two-phase 1.0.0, run the same way):
  10/10 solved, score 585,400.
