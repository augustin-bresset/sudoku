// Checks the quality of generated puzzles: unique solution, no lopsided grid, and a level that means something.
// Origin: remark of 2026-12-28, "the puzzles look weird". Measured then: 10 to 30 % of the puzzles had an empty
// row, column or box, Medium was often as easy as Easy, and Fiendish could only be finished by guessing.
// Run: node tests/puzzles.test.js [level]
'use strict';
require('../www/js/engine.js');
const E = globalThis.SudokuEngine;

const COUNT = { facile: 60, moyen: 60, difficile: 40, expert: 20, diabolique: 12, impossible: 12 };
const only = process.argv[2];
const failures = [];
const levels = only ? [only] : E.LEVELS;

for (const level of levels) {
  const seen = { notUnique: 0, emptyUnit: 0, poorBox: 0, fullUnit: 0, missingDigit: 0, wrongLevel: 0 };
  const techniques = {};
  let worst = 0;
  for (let k = 0; k < COUNT[level]; k++) {
    const start = Date.now();
    const g = E.generate(level, 20000);
    worst = Math.max(worst, Date.now() - start);
    if (E.countSolutions(g.puzzle, 2) !== 1 || String(E.solve(g.puzzle)) !== String(g.solution)) seen.notUnique++;
    const clues = E.UNITS.map(unit => unit.filter(i => g.puzzle[i]).length);
    if (clues.some(n => n === 0)) seen.emptyUnit++;
    if (clues.slice(18).some(n => n < 2)) seen.poorBox++;
    if (clues.some(n => n === 9)) seen.fullUnit++;
    if ([1, 2, 3, 4, 5, 6, 7, 8, 9].some(d => !g.puzzle.includes(d))) seen.missingDigit++;
    const rated = E.rate(g.puzzle);
    const boxOnly = E.solvedByBoxes ? E.solvedByBoxes(g.puzzle) : false;
    const name = boxOnly ? 'box scan' : `technique ${rated.level}`;
    techniques[name] = (techniques[name] || 0) + 1;
    const ok = {
      facile: boxOnly,
      moyen: !boxOnly && rated.level <= 2,
      difficile: rated.level === 3 || rated.level === 4,
      expert: rated.level === 5,
      diabolique: rated.level === 6, // needs chains, but never a guess
      impossible: rated.level === 7,
    }[level];
    if (!ok) seen.wrongLevel++;
  }
  // The "impossible" puzzles are published ones: their layout is what it is.
  if (level === 'impossible') { seen.emptyUnit = 0; seen.poorBox = 0; }
  const bad = Object.entries(seen).filter(([, n]) => n);
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${level}: ${COUNT[level]} puzzles, slowest ${worst} ms,`, techniques, bad.length ? Object.fromEntries(bad) : '');
  if (bad.length) failures.push(level);
}
if (failures.length) { console.error(`FAILED: ${failures.join(', ')}`); process.exit(1); }
