// Plays whole games with hints only: every hint must come with a reasoning, at every level.
// Origin: remark of 2026-12-28, "does the help justify how a digit could be found?". Measured then: 2 to 8 % of
// the moves of the three hardest levels gave the digit with no reason, precisely where a player gets stuck.
// Run: node tests/hint-coverage.test.js [level]
'use strict';
require('../www/js/engine.js');
const { check } = require('./hint-check.js');
const E = globalThis.SudokuEngine;

const GAMES = { facile: 8, moyen: 8, difficile: 8, expert: 8, diabolique: 6, impossible: 6 };
const only = process.argv[2];
let failed = false;
for (const level of only ? [only] : E.LEVELS) {
  let hints = 0, unexplained = 0, worst = 0, longest = 0;
  const kinds = {};
  for (let k = 0; k < GAMES[level]; k++) {
    const g = level === 'impossible'
      ? E.disguise([...E.HARDEST[k]].map(Number), E.solve([...E.HARDEST[k]].map(Number)))
      : E.generate(level, 20000);
    const values = g.puzzle.slice();
    while (values.some(v => !v)) {
      const start = Date.now();
      const hint = E.explain(values, g.solution, -1);
      worst = Math.max(worst, Date.now() - start);
      hints++;
      if (!hint) {
        unexplained++;
        const i = values.indexOf(0);
        values[i] = g.solution[i];
        continue;
      }
      check(values, g.solution, hint);
      longest = Math.max(longest, hint.steps.length);
      for (const s of hint.steps) kinds[s.kind] = (kinds[s.kind] || 0) + 1;
      values[hint.cell] = hint.digit;
    }
  }
  // The "impossible" puzzles are the hardest ever published: a few of their moves only have proofs far too long
  // to read, and the app says so. Everywhere else, every digit must be explained.
  const allowed = level === 'impossible' ? 0.05 * hints : 0;
  const ok = unexplained <= allowed && worst < 1500;
  failed = failed || !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${level}: ${hints} hints, ${unexplained} without a reason, at most ${longest} steps, slowest ${worst} ms`, kinds);
}
if (failed) process.exit(1);
