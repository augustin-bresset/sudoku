// Every hint has a text in both languages, and the sentence that points at framed digits agrees with their number.
// Origin: 2026-12-28, "Regardez les 6 encadrés (L1 C2)" was shown for a single framed digit.
'use strict';
const assert = require('node:assert');
globalThis.window = globalThis;
require('../www/js/engine.js');
require('../www/js/i18n.js');
const E = globalThis.SudokuEngine, { fr, en } = globalThis.I18N;

assert.deepEqual(Object.keys(fr).sort(), Object.keys(en).sort(), 'both languages have the same texts');
assert.match(fr.explain.because({ digit: 6 }, [1]), /le 6 encadré \(L1 C2\)/);
assert.match(fr.explain.because({ digit: 6 }, [1, 80]), /les 6 encadrés \(L1 C2 et L9 C9\)/);
assert.match(en.explain.because({ digit: 6 }, [1]), /the framed 6 \(R1C2\)/);
assert.match(en.explain.because({ digit: 6 }, [1, 80]), /the framed 6s \(R1C2 and R9C9\)/);

for (const texts of [fr, en]) {
  assert.notEqual(texts['review.suspects']({ count: 1, among: 1 }), texts['review.suspects']({ count: 1, among: 3 }));
  assert.match(texts['review.suspects']({ count: 2, among: 3 }), / 2 /);
}

const kinds = new Set();
for (let k = 0; k < 30; k++) {
  const g = E.generate(['expert', 'diabolique', 'impossible'][k % 3], 5000), values = g.puzzle.slice();
  for (let h; values.includes(0) && (h = E.explain(values, g.solution, -1)); values[h.cell] = h.digit) {
    for (const s of h.steps) {
      kinds.add(s.kind);
      for (const lang of [fr, en]) assert.doesNotMatch(lang.explain.step(s), /undefined|NaN|\[object/);
    }
  }
}
console.log('ok   texts for', [...kinds].join(', '));
