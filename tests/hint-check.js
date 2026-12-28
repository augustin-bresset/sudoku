// Independent check of a hint: redoes the reasoning with plain sets, without the engine's code.
'use strict';

const row = i => Math.floor(i / 9), col = i => i % 9, box = i => Math.floor(row(i) / 3) * 3 + Math.floor(col(i) / 3);
const unitCells = u => [...Array(81).keys()].filter(i => (u < 9 ? row(i) === u : u < 18 ? col(i) === u - 9 : box(i) === u - 18));
const sees = (a, b) => a !== b && (row(a) === row(b) || col(a) === col(b) || box(a) === box(b));
const digits = m => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => m & (1 << (d - 1)));
const same = (a, b) => a.length === b.length && [...a].sort().every((x, k) => x === [...b].sort()[k]);

function check(values, solution, hint) {
  const fail = msg => { throw new Error(msg + ' — ' + JSON.stringify({ cell: hint.cell, digit: hint.digit, steps: hint.steps.map(s => s.kind) })); };
  // Candidats de départ : ce que les chiffres placés autorisent.
  const cand = values.map((v, i) => v ? new Set() : new Set([1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => !values.some((w, j) => w === d && sees(i, j)))));
  const where = (u, d) => unitCells(u).filter(i => cand[i].has(d));

  for (const s of hint.steps) {
    const elim = s.elim.map(([i, m]) => [i, digits(m)]);
    if (!elim.length) fail('étape sans élimination');
    for (const [i, ds] of elim) {
      if (ds.includes(solution[i])) fail(`étape ${s.kind} retire la bonne réponse de la case ${i}`);
      if (!ds.every(d => cand[i].has(d))) fail(`étape ${s.kind} retire un candidat déjà absent`);
    }
    if (s.kind === 'pointing') {
      if (!same(where(s.box, s.digit), s.cells)) fail('pointage : cases du bloc incomplètes');
      if (!s.cells.every(i => unitCells(s.unit).includes(i))) fail('pointage : cases hors de la ligne');
      if (!elim.every(([i, ds]) => unitCells(s.unit).includes(i) && box(i) !== s.box - 18 && same(ds, [s.digit]))) fail('pointage : élimination hors de la ligne');
    } else if (s.kind === 'claiming') {
      if (!same(where(s.unit, s.digit), s.cells)) fail('réclamation : cases de la ligne incomplètes');
      if (!s.cells.every(i => box(i) === s.box - 18)) fail('réclamation : cases hors du bloc');
      if (!elim.every(([i, ds]) => box(i) === s.box - 18 && !unitCells(s.unit).includes(i) && same(ds, [s.digit]))) fail('réclamation : élimination hors du bloc');
    } else if (s.kind === 'nakedPair' || s.kind === 'nakedTriple') {
      const k = s.kind === 'nakedPair' ? 2 : 3;
      if (s.cells.length !== k || s.digits.length !== k) fail('sous-ensemble nu : taille');
      if (!s.cells.every(i => unitCells(s.unit).includes(i) && [...cand[i]].every(d => s.digits.includes(d)))) fail('sous-ensemble nu : candidats en trop');
      if (!elim.every(([i, ds]) => unitCells(s.unit).includes(i) && !s.cells.includes(i) && ds.every(d => s.digits.includes(d)))) fail('sous-ensemble nu : élimination invalide');
    } else if (s.kind === 'hiddenPair') {
      if (!s.digits.every(d => same(where(s.unit, d), s.cells))) fail('paire cachée : chiffres ailleurs');
      if (!elim.every(([i, ds]) => s.cells.includes(i) && ds.every(d => !s.digits.includes(d)))) fail('paire cachée : élimination invalide');
    } else if (s.kind === 'xWing') {
      for (const u of s.lines) {
        const w = where(u, s.digit);
        if (w.length !== 2 || !w.every(i => s.cells.includes(i))) fail('X-Wing : ligne de base invalide');
      }
      if (!s.cells.every(i => s.covers.some(c => unitCells(c).includes(i)))) fail('X-Wing : coins hors des lignes couvertes');
      if (!elim.every(([i, ds]) => s.covers.some(c => unitCells(c).includes(i)) && !s.cells.includes(i) && same(ds, [s.digit]))) fail('X-Wing : élimination invalide');
    } else if (s.kind === 'hiddenTriple') {
      if (s.cells.length !== 3 || s.digits.length !== 3) fail('hidden triple: size');
      if (!s.digits.every(d => where(s.unit, d).length && where(s.unit, d).every(i => s.cells.includes(i)))) fail('hidden triple: digits elsewhere');
      if (!elim.every(([i, ds]) => s.cells.includes(i) && ds.every(d => !s.digits.includes(d)))) fail('hidden triple: invalid elimination');
    } else if (s.kind === 'swordfish') {
      if (s.lines.length !== 3 || s.covers.length !== 3) fail('swordfish: size');
      for (const u of s.lines) if (!where(u, s.digit).every(i => s.covers.some(c => unitCells(c).includes(i)))) fail('swordfish: invalid base line');
      if (!elim.every(([i, ds]) => s.covers.some(c => unitCells(c).includes(i)) && !s.lines.some(u => unitCells(u).includes(i)) && same(ds, [s.digit]))) fail('swordfish: invalid elimination');
    } else if (s.kind === 'yWing') {
      const [a, b] = s.wings, [x, y] = s.digits;
      const holds = (i, ds) => same([...cand[i]], ds);
      if (!sees(a, s.pivot) || !sees(b, s.pivot) || !holds(s.pivot, [x, y])) fail('Y-Wing: pivot');
      if (!(holds(a, [x, s.digit]) && holds(b, [y, s.digit])) && !(holds(a, [y, s.digit]) && holds(b, [x, s.digit]))) fail('Y-Wing: wings');
      if (!elim.every(([i, ds]) => sees(i, a) && sees(i, b) && same(ds, [s.digit]))) fail('Y-Wing: invalid elimination');
    } else if (s.kind === 'contradiction') {
      // Replays the supposition with only the placements that the explanation shows.
      const v = values.slice(), c = values.map((x, i) => (x ? new Set() : new Set([1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => !values.some((w, j) => w === d && sees(i, j))))));
      const put = (i, d) => { v[i] = d; c[i] = new Set(); c.forEach((set, j) => { if (sees(i, j)) set.delete(d); }); };
      if (!c[s.cell].has(s.digit)) fail('contradiction: supposition already ruled out');
      put(s.cell, s.digit);
      for (const p of s.trace) {
        if (v[p.cell] || !c[p.cell].has(p.digit)) fail('contradiction: impossible placement');
        if (p.type === 'naked' && c[p.cell].size !== 1) fail('contradiction: placement not forced (cell)');
        if (p.type === 'hidden' && !same(unitCells(p.unit).filter(i => c[i].has(p.digit)), [p.cell])) fail('contradiction: placement not forced (unit)');
        put(p.cell, p.digit);
      }
      const { dead } = s;
      if ('unit' in dead) {
        if (unitCells(dead.unit).some(i => v[i] === dead.digit || c[i].has(dead.digit))) fail('contradiction: the unit still has room');
      } else if (v[dead.cell] || c[dead.cell].size) fail('contradiction: the cell still has a digit');
      if (!same(elim.map(([i, ds]) => i + ':' + ds), [s.cell + ':' + s.digit])) fail('contradiction: invalid elimination');
    } else fail('technique inconnue ' + s.kind);
    for (const [i, ds] of elim) ds.forEach(d => cand[i].delete(d));
  }

  // The digits pointed at on the grid must rule out what the text says they do.
  if (hint.because.some(i => !values[i])) fail('witness: empty cell');
  if (hint.single.type === 'naked') {
    const excluded = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => values.some((w, j) => w === d && sees(hint.cell, j)));
    if (!same(hint.because.map(i => values[i]), excluded) || !hint.because.every(i => sees(i, hint.cell))) fail('witness: missing digit');
  } else {
    if (!hint.because.every(i => values[i] === hint.digit)) fail('witness: wrong digit');
    for (const i of unitCells(hint.single.unit)) {
      if (i === hint.cell || values[i] || cand[i].has(hint.digit)) continue;
      const byDigit = values.some((w, j) => w === hint.digit && sees(i, j));
      if (byDigit && !hint.because.some(j => sees(i, j))) fail('witness: cell not covered');
    }
  }

  if (values[hint.cell]) fail('case déjà remplie');
  if (hint.digit !== solution[hint.cell]) fail('chiffre faux');
  if (hint.single.type === 'naked') {
    if (!same([...cand[hint.cell]], [hint.digit])) fail('singleton nu : il reste ' + [...cand[hint.cell]]);
  } else {
    const u = hint.single.unit;
    if (unitCells(u).some(i => values[i] === hint.digit)) fail('singleton caché : chiffre déjà placé');
    if (!same(where(u, hint.digit), [hint.cell])) fail('singleton caché : plusieurs places');
  }
}

module.exports = { check };
