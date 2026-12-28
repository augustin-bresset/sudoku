// Vérifie que chaque indice expliqué correspond à une déduction valide.
// Le contrôle est refait ici de façon indépendante (ensembles simples, sans le code du moteur).
// Lancer : npm test
'use strict';
require('../www/js/engine.js');
const E = globalThis.SudokuEngine;

const { check } = require('./hint-check.js');

let total = 0, none = 0, ms = 0, worst = 0;
const byKind = {}, byDepth = {};
for (const level of E.LEVELS) {
  for (let k = 0; k < (level === 'impossible' ? 12 : 25); k++) {
    const g = E.generate(level, 3000);
    // Grille en cours de partie : une part aléatoire des cases vides déjà remplie correctement.
    const fill = Math.random() * 0.7;
    const values = g.puzzle.map((v, i) => v || (Math.random() < fill ? g.solution[i] : 0));
    const empty = values.map((v, i) => v ? -1 : i).filter(i => i >= 0);
    if (!empty.length) continue;
    const prefer = Math.random() < 0.5 ? empty[Math.floor(Math.random() * empty.length)] : -1;
    const t = Date.now();
    const hint = E.explain(values, g.solution, prefer);
    const dt = Date.now() - t;
    ms += dt; worst = Math.max(worst, dt); total++;
    if (!hint) { none++; continue; }
    check(values, g.solution, hint);
    byDepth[hint.steps.length] = (byDepth[hint.steps.length] || 0) + 1;
    const kind = hint.steps.length ? hint.steps.map(s => s.kind).join('+') : hint.single.type;
    byKind[kind] = (byKind[kind] || 0) + 1;
  }
}
console.log(`${total} indices vérifiés, tous valides. Sans déduction simple : ${none}.`);
console.log('Nombre d\'étapes :', byDepth);
console.log('Techniques :', byKind);
console.log(`Temps moyen ${(ms / total).toFixed(1)} ms, pire ${worst} ms.`);
