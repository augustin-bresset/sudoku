// A grid that cannot be solved: the wrong digits are named when that is certain, otherwise they are among the suspects.
'use strict';
const assert = require('node:assert');
require('../www/js/engine.js');
const E = globalThis.SudokuEngine;
const GIVENS = [...'900000004083607920050000070000328000200060003000475000010000060032709140700000009'].map(Number);
const solution = E.solve(GIVENS), empty = new Array(81).fill(0);
const change = (cells, at) => cells.map((d, i) => (i in at ? at[i] : d));
const other = i => solution[i] % 9 + 1;

assert.deepEqual(E.culprits(GIVENS), { cells: [], count: 0, sure: false }, 'nothing to blame in a valid grid');

// A finished grid with mistakes: each of them is found, even when they do not touch each other.
for (const bad of [[0], [0, 40], [4, 40, 76]]) {
  const got = E.culprits(change(solution, Object.fromEntries(bad.map(i => [i, other(i)]))));
  assert.deepEqual(got, { cells: bad, count: bad.length, sure: true });
}

// Two equal digits in a row and nothing else to go by: both are suspects, neither is accused.
const pair = E.culprits(change(empty, { 0: 5, 8: 5 }));
assert.deepEqual(pair, { cells: [0, 8], count: 1, sure: false });
// The digits already found tell them apart.
const row = E.culprits(change(empty, { 0: 5, 8: 5 }), change(empty, { 27: 5, 40: 1, 10: 1, 19: 2, 1: 3 }));
assert.equal(row.cells.includes(0), true);

// One digit changed in real puzzles: an accusation is never wrong, and the culprit is always shown.
let sure = 0;
const N = 60;
for (let k = 0; k < N;) {
  const g = E.generate(['facile', 'moyen', 'difficile'][k % 3], 1000);
  const clues = [...g.puzzle.keys()].filter(i => g.puzzle[i]), bad = clues[k * 7 % clues.length];
  const holes = [...g.puzzle.keys()].filter(i => !g.puzzle[i]);
  const puzzle = change(g.puzzle, { [bad]: g.solution[bad] % 9 + 1 });
  if (E.countSolutions(puzzle, 1)) continue; // the change went unnoticed: nothing to find
  const written = change(empty, Object.fromEntries(holes.filter((_, n) => n % 4 === 0).map(i => [i, g.solution[i]])));
  const got = E.culprits(puzzle, written);
  assert.ok(got.cells.includes(bad), 'the wrong digit is shown');
  if (got.sure) { assert.deepEqual(got.cells, [bad], 'no correct digit is accused'); sure++; }
  k++;
}
assert.ok(sure > N / 2, `most culprits are named (${sure} of ${N})`);
console.log(`ok   culprits named in ${sure} of ${N} grids, shown among suspects in the others`);

// 2026-12-28: a misread printed digit (row 3, column 8) left another valid puzzle, and correct handwritten digits
// were the ones declared wrong. The printed digit that would reconcile everything must be pointed out.
{
  const GIVENS_2 = [...'900000004083607920050000070000328000200060003000475000010000060032709140700000009'].map(Number);
  const WRITTEN_2 = [...'000000600000000000006000000000000000000000000300000000009000000600000000000006000'].map(Number);
  const SOLUTION_2 = E.solve(GIVENS_2);
  const PRINTED = GIVENS_2.map((d, i) => (i === 25 ? SOLUTION_2[25] % 9 + 1 : d));
  assert.equal(E.countSolutions(PRINTED, 2), 1);
  const wrong = WRITTEN_2.filter((d, i) => d && d !== E.solve(PRINTED)[i]);
  assert.equal(wrong.length, 2, 'two correct digits look wrong');
  assert.ok(E.misread(PRINTED, WRITTEN_2).includes(25), 'the misread digit is suspected');
  assert.deepEqual(E.misread(GIVENS_2, WRITTEN_2), [], 'nothing suspected in a correct reading');
}
