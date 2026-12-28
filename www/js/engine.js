/*
 * Moteur de sudoku : génération de grilles à solution unique et évaluation
 * de la difficulté selon les techniques logiques nécessaires pour les résoudre.
 * Fonctionne aussi bien dans la page que dans un Web Worker.
 */
(function (root) {
  'use strict';

  const ALL = 0x1ff;
  const ROW = new Uint8Array(81);
  const COL = new Uint8Array(81);
  const BOX = new Uint8Array(81);
  const UNITS = [];   // 27 unités : 9 lignes, 9 colonnes, 9 blocs
  const PEERS = [];   // 20 voisins par case
  const POP = new Uint8Array(512);
  const DIGIT = new Uint8Array(257); // bit -> chiffre

  for (let i = 0; i < 81; i++) {
    ROW[i] = Math.floor(i / 9);
    COL[i] = i % 9;
    BOX[i] = Math.floor(ROW[i] / 3) * 3 + Math.floor(COL[i] / 3);
  }
  for (let u = 0; u < 27; u++) UNITS.push([]);
  for (let i = 0; i < 81; i++) {
    UNITS[ROW[i]].push(i);
    UNITS[9 + COL[i]].push(i);
    UNITS[18 + BOX[i]].push(i);
  }
  for (let i = 0; i < 81; i++) {
    const set = new Set();
    for (let j = 0; j < 81; j++) {
      if (j !== i && (ROW[j] === ROW[i] || COL[j] === COL[i] || BOX[j] === BOX[i])) set.add(j);
    }
    PEERS.push([...set]);
  }
  for (let m = 1; m < 512; m++) POP[m] = POP[m >> 1] + (m & 1);
  for (let d = 1; d <= 9; d++) DIGIT[1 << (d - 1)] = d;

  const bit = d => 1 << (d - 1);

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function digitsOf(mask) {
    const out = [];
    for (let d = 1; d <= 9; d++) if (mask & bit(d)) out.push(d);
    return out;
  }

  /* ---------- Résolution par backtracking (bitmasks) ---------- */

  // Compte les solutions jusqu'à `limit`. Si `randomize`, remplit `grid` avec la première trouvée.
  function search(grid, limit, randomize) {
    const g = grid;
    const rows = new Uint16Array(9), cols = new Uint16Array(9), boxes = new Uint16Array(9);
    for (let i = 0; i < 81; i++) {
      if (!g[i]) continue;
      const b = bit(g[i]);
      if ((rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & b) return 0;
      rows[ROW[i]] |= b; cols[COL[i]] |= b; boxes[BOX[i]] |= b;
    }
    let count = 0;

    function rec() {
      let best = -1, bestMask = 0, bestN = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ~(rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & ALL;
        const n = POP[m];
        if (n < bestN) {
          best = i; bestMask = m; bestN = n;
          if (n <= 1) break;
        }
      }
      if (best === -1) { count++; return count >= limit; }
      if (bestN === 0) return false;

      const r = ROW[best], c = COL[best], x = BOX[best];
      let digits = digitsOf(bestMask);
      if (randomize) shuffle(digits);
      for (const d of digits) {
        const b = bit(d);
        g[best] = d; rows[r] |= b; cols[c] |= b; boxes[x] |= b;
        if (rec()) return true;
        rows[r] &= ~b; cols[c] &= ~b; boxes[x] &= ~b;
      }
      g[best] = 0;
      return false;
    }

    rec();
    return count;
  }

  function countSolutions(cells, limit = 2) {
    return search(cells.slice(), limit, false);
  }

  function solve(cells) {
    const g = cells.slice();
    return search(g, 1, false) ? g : null;
  }

  function randomSolution() {
    const g = new Array(81).fill(0);
    search(g, 1, true);
    return g;
  }

  // Removes digits (in symmetric pairs) while the solution stays unique. `floor` keeps the layout balanced:
  // no row, column or box runs empty, and every digit still shows up somewhere.
  function carve(solution, minClues, floor) {
    const p = solution.slice();
    let clues = 81;
    const perUnit = new Uint8Array(27).fill(9), perDigit = new Uint8Array(10).fill(9);
    const count = (i, by) => {
      perUnit[ROW[i]] += by; perUnit[9 + COL[i]] += by; perUnit[18 + BOX[i]] += by;
      perDigit[solution[i]] += by;
    };
    const balanced = i => perUnit[ROW[i]] >= floor.line && perUnit[9 + COL[i]] >= floor.line &&
      perUnit[18 + BOX[i]] >= floor.box && perDigit[solution[i]] >= floor.digit;
    for (const i of shuffle([...Array(81).keys()])) {
      if (clues <= minClues) break;
      if (!p[i]) continue;
      const pair = i === 40 ? [i] : [i, 80 - i];
      for (const k of pair) { p[k] = 0; count(k, -1); }
      if (clues - pair.length >= minClues && pair.every(balanced) && countSolutions(p, 2) === 1) {
        clues -= pair.length;
      } else {
        for (const k of pair) { p[k] = solution[k]; count(k, 1); }
      }
    }
    return p;
  }

  /* ---------- Évaluation logique ---------- */

  // Niveaux de technique :
  // 1 singleton nu, 2 singleton caché, 3 alignement (pointage / réclamation),
  // 4 paires et triplets nus, paires cachées, 5 triplets cachés, X-Wing, Y-Wing, Swordfish,
  // 6 chaînes d'implications, 7 au-delà (il faut des réseaux de chaînes ou des essais).
  // `maxLevel` arrête l'analyse plus tôt : une grille bloquée renvoie alors 7, « plus dur que maxLevel ».
  function rate(puzzle, maxLevel = 6) {
    const v = puzzle.slice();
    const cand = new Uint16Array(81);
    for (let i = 0; i < 81; i++) {
      if (v[i]) continue;
      let used = 0;
      for (const p of PEERS[i]) if (v[p]) used |= bit(v[p]);
      cand[i] = ~used & ALL;
    }
    let empty = v.filter(x => !x).length;
    let level = 0;

    function place(i, d) {
      v[i] = d; cand[i] = 0; empty--;
      const b = bit(d);
      for (const p of PEERS[i]) cand[p] &= ~b;
    }

    function nakedSingle() {
      for (let i = 0; i < 81; i++) {
        if (!v[i] && POP[cand[i]] === 1) { place(i, DIGIT[cand[i]]); return true; }
      }
      return false;
    }

    function hiddenSingle() {
      for (const unit of UNITS) {
        for (let d = 1; d <= 9; d++) {
          const b = bit(d);
          let where = -1, n = 0;
          for (const i of unit) if (!v[i] && (cand[i] & b)) { where = i; n++; if (n > 1) break; }
          if (n === 1) { place(where, d); return true; }
        }
      }
      return false;
    }

    function eliminate(cells, mask) {
      let changed = false;
      for (const i of cells) {
        if (!v[i] && (cand[i] & mask)) { cand[i] &= ~mask; changed = true; }
      }
      return changed;
    }

    function lockedCandidates() {
      for (let d = 1; d <= 9; d++) {
        const b = bit(d);
        // Pointage : dans un bloc, le chiffre n'est possible que sur une ligne/colonne.
        for (let x = 0; x < 9; x++) {
          const cells = UNITS[18 + x].filter(i => !v[i] && (cand[i] & b));
          if (cells.length < 2) continue;
          const r = ROW[cells[0]], c = COL[cells[0]];
          if (cells.every(i => ROW[i] === r) &&
              eliminate(UNITS[r].filter(i => BOX[i] !== x), b)) return true;
          if (cells.every(i => COL[i] === c) &&
              eliminate(UNITS[9 + c].filter(i => BOX[i] !== x), b)) return true;
        }
        // Réclamation : dans une ligne/colonne, le chiffre n'est possible que dans un bloc.
        for (let u = 0; u < 18; u++) {
          const cells = UNITS[u].filter(i => !v[i] && (cand[i] & b));
          if (cells.length < 2) continue;
          const x = BOX[cells[0]];
          if (cells.every(i => BOX[i] === x) &&
              eliminate(UNITS[18 + x].filter(i => !UNITS[u].includes(i)), b)) return true;
        }
      }
      return false;
    }

    function combos(arr, k, fn, start = 0, picked = []) {
      if (picked.length === k) return fn(picked);
      for (let i = start; i < arr.length; i++) {
        picked.push(arr[i]);
        if (combos(arr, k, fn, i + 1, picked)) return true;
        picked.pop();
      }
      return false;
    }

    function nakedSubset(k) {
      for (const unit of UNITS) {
        const open = unit.filter(i => !v[i]);
        const pool = open.filter(i => POP[cand[i]] >= 2 && POP[cand[i]] <= k);
        if (pool.length < k) continue;
        const hit = combos(pool, k, picked => {
          let union = 0;
          for (const i of picked) union |= cand[i];
          if (POP[union] !== k) return false;
          return eliminate(open.filter(i => !picked.includes(i)), union);
        });
        if (hit) return true;
      }
      return false;
    }

    function hiddenSubset(k) {
      for (const unit of UNITS) {
        const open = unit.filter(i => !v[i]);
        if (open.length <= k) continue;
        const where = {};
        const pool = [];
        for (let d = 1; d <= 9; d++) {
          const cells = open.filter(i => cand[i] & bit(d));
          if (cells.length >= 2 && cells.length <= k) { where[d] = cells; pool.push(d); }
        }
        if (pool.length < k) continue;
        const hit = combos(pool, k, digits => {
          const cells = new Set();
          let mask = 0;
          for (const d of digits) { mask |= bit(d); for (const i of where[d]) cells.add(i); }
          if (cells.size !== k) return false;
          let changed = false;
          for (const i of cells) {
            if (cand[i] & ~mask) { cand[i] &= mask; changed = true; }
          }
          return changed;
        });
        if (hit) return true;
      }
      return false;
    }

    // X-Wing (k = 2) et Swordfish (k = 3), sur lignes puis colonnes.
    function fish(k) {
      for (let d = 1; d <= 9; d++) {
        const b = bit(d);
        for (const byRow of [true, false]) {
          const base = byRow ? 0 : 9, cover = byRow ? 9 : 0;
          const lines = [];
          for (let u = 0; u < 9; u++) {
            const pos = UNITS[base + u].filter(i => !v[i] && (cand[i] & b)).map(i => byRow ? COL[i] : ROW[i]);
            if (pos.length >= 2 && pos.length <= k) lines.push({ u, pos });
          }
          if (lines.length < k) continue;
          const hit = combos(lines, k, picked => {
            const coverSet = new Set();
            for (const l of picked) for (const p of l.pos) coverSet.add(p);
            if (coverSet.size !== k) return false;
            const baseUnits = picked.map(l => l.u);
            let changed = false;
            for (const c of coverSet) {
              const cells = UNITS[cover + c].filter(i => !baseUnits.includes(byRow ? ROW[i] : COL[i]));
              if (eliminate(cells, b)) changed = true;
            }
            return changed;
          });
          if (hit) return true;
        }
      }
      return false;
    }

    function yWing() {
      const pairs = [];
      for (let i = 0; i < 81; i++) if (!v[i] && POP[cand[i]] === 2) pairs.push(i);
      for (const pivot of pairs) {
        const pm = cand[pivot];
        const wings = PEERS[pivot].filter(i => !v[i] && POP[cand[i]] === 2 && POP[cand[i] & pm] === 1);
        for (let a = 0; a < wings.length; a++) {
          for (let b = a + 1; b < wings.length; b++) {
            const wa = cand[wings[a]], wb = cand[wings[b]];
            if ((wa & pm) === (wb & pm)) continue;
            const z = wa & wb & ~pm;
            if (POP[z] !== 1 || POP[wa | wb | pm] !== 3) continue;
            const targets = PEERS[wings[a]].filter(i => i !== pivot && PEERS[wings[b]].includes(i));
            if (eliminate(targets, z)) return true;
          }
        }
      }
      return false;
    }

    // Chaînes d'implications : on suppose un candidat vrai et on suit les conséquences forcées
    // (vrai ⇒ ses voisins sont faux ; faux ⇒ son unique partenaire de case ou d'unité est vrai).
    // Si l'on aboutit à une contradiction, le candidat est éliminé. Couvre X-Chains, XY-Chains,
    // W-Wing, coloriage et boucles alternées.
    const state = new Int8Array(729);
    const queue = new Int16Array(729 * 2);

    function strongLinks() {
      const links = Array.from({ length: 729 }, () => []);
      for (let i = 0; i < 81; i++) {
        if (v[i] || POP[cand[i]] !== 2) continue;
        const [a, b] = digitsOf(cand[i]);
        links[i * 9 + a - 1].push(i * 9 + b - 1);
        links[i * 9 + b - 1].push(i * 9 + a - 1);
      }
      for (const unit of UNITS) {
        for (let d = 1; d <= 9; d++) {
          const cells = unit.filter(i => !v[i] && (cand[i] & bit(d)));
          if (cells.length !== 2) continue;
          links[cells[0] * 9 + d - 1].push(cells[1] * 9 + d - 1);
          links[cells[1] * 9 + d - 1].push(cells[0] * 9 + d - 1);
        }
      }
      return links;
    }

    function contradicts(start, strong) {
      state.fill(0);
      let head = 0, tail = 0;
      state[start] = 1;
      queue[tail++] = start;
      while (head < tail) {
        const n = queue[head++];
        const i = (n / 9) | 0, d = (n % 9) + 1;
        if (state[n] === 1) {
          // Vrai : les autres chiffres de la case et le même chiffre chez les voisins sont faux.
          for (let e = 1; e <= 9; e++) {
            if (e === d || !(cand[i] & bit(e))) continue;
            const m = i * 9 + e - 1;
            if (state[m] === 1) return true;
            if (!state[m]) { state[m] = -1; queue[tail++] = m; }
          }
          for (const p of PEERS[i]) {
            if (v[p] || !(cand[p] & bit(d))) continue;
            const m = p * 9 + d - 1;
            if (state[m] === 1) return true;
            if (!state[m]) { state[m] = -1; queue[tail++] = m; }
          }
        } else {
          for (const m of strong[n]) {
            if (state[m] === -1) return true;
            if (!state[m]) { state[m] = 1; queue[tail++] = m; }
          }
        }
      }
      return false;
    }

    function chains() {
      const strong = strongLinks();
      // Les cases à deux candidats d'abord : leurs chaînes sont les plus courtes.
      const order = [];
      for (let i = 0; i < 81; i++) if (!v[i]) order.push(i);
      order.sort((a, b) => POP[cand[a]] - POP[cand[b]]);
      for (const i of order) {
        for (const d of digitsOf(cand[i])) {
          if (contradicts(i * 9 + d - 1, strong)) { cand[i] &= ~bit(d); return true; }
        }
      }
      return false;
    }

    const steps = [
      [1, nakedSingle],
      [2, hiddenSingle],
      [3, lockedCandidates],
      [4, () => nakedSubset(2)],
      [4, () => hiddenSubset(2)],
      [4, () => nakedSubset(3)],
      [5, () => hiddenSubset(3)],
      [5, () => fish(2)],
      [5, yWing],
      [5, () => fish(3)],
      [6, chains],
    ];

    while (empty > 0) {
      let progressed = false;
      for (const [lvl, step] of steps) {
        if (lvl > maxLevel) break;
        if (step()) { level = Math.max(level, lvl); progressed = true; break; }
      }
      if (!progressed) return { level: 7, solved: false, grid: v };
    }
    return { level, solved: true, grid: v };
  }

  // True when scanning boxes is enough: each digit placed is the only one of its kind left in a box,
  // or fills the last hole of a row or column. This is how beginners play.
  function solvedByBoxes(puzzle) {
    const v = puzzle.slice();
    let empty = v.filter(x => !x).length;
    while (empty) {
      const next = singles(v, baseCandidates(v)).find(s => s.single.type === 'hidden' &&
        (s.single.unit >= 18 || UNITS[s.single.unit].filter(i => !v[i]).length === 1));
      if (!next) return false;
      v[next.cell] = next.digit;
      empty--;
    }
    return true;
  }

  /* ---------- Indice expliqué ---------- */

  // Cherche un chiffre que l'on peut déduire à partir des chiffres déjà placés (`values`, sans erreur),
  // avec au plus deux étapes d'élimination avant le singleton. Renvoie une explication structurée :
  //   { cell, digit, single: { type: 'naked' | 'hidden', unit }, steps: [étape...] }
  // ou null si aucune déduction simple n'existe. Le texte est produit par l'interface (js/i18n.js).
  const HINT_DEPTH = 2;

  function baseCandidates(values) {
    const cand = new Uint16Array(81);
    for (let i = 0; i < 81; i++) {
      if (values[i]) continue;
      let used = 0;
      for (const p of PEERS[i]) if (values[p]) used |= bit(values[p]);
      cand[i] = ~used & ALL;
    }
    return cand;
  }

  // Singletons : nu (une seule possibilité dans la case) ou caché (une seule place dans une unité).
  function singles(values, cand, only = -1) {
    const out = [];
    // Ordre de préférence : bloc, ligne, colonne (le plus intuitif d'abord), puis singleton nu.
    for (const u of [...Array(9).keys()].map(x => 18 + x).concat([...Array(18).keys()])) {
      for (let d = 1; d <= 9; d++) {
        let where = -1, n = 0, placed = false;
        for (const i of UNITS[u]) {
          if (values[i] === d) { placed = true; break; }
          if (!values[i] && (cand[i] & bit(d))) { where = i; n++; }
        }
        if (!placed && n === 1 && (only < 0 || where === only)) out.push({ cell: where, digit: d, single: { type: 'hidden', unit: u } });
      }
    }
    for (let i = 0; i < 81; i++) {
      if (only >= 0 && i !== only) continue;
      if (!values[i] && POP[cand[i]] === 1) out.push({ cell: i, digit: DIGIT[cand[i]], single: { type: 'naked' } });
    }
    return out;
  }

  function subsets(arr, k, start = 0, picked = [], out = []) {
    if (picked.length === k) { out.push(picked.slice()); return out; }
    for (let i = start; i < arr.length; i++) { picked.push(arr[i]); subsets(arr, k, i + 1, picked, out); picked.pop(); }
    return out;
  }

  // Toutes les éliminations simples possibles dans l'état `cand`. Chaque étape liste ses cases clés
  // (`cells`) et ce qu'elle retire (`elim` : [case, masque]).
  function eliminationSteps(values, cand) {
    const steps = [];
    const open = u => UNITS[u].filter(i => !values[i]);
    const elimOf = (cells, mask) => cells.filter(i => cand[i] & mask).map(i => [i, cand[i] & mask]);

    for (let d = 1; d <= 9; d++) {
      const b = bit(d);
      // Pointage : dans un bloc, le chiffre n'est possible que sur une ligne ou une colonne.
      for (let x = 0; x < 9; x++) {
        const cells = open(18 + x).filter(i => cand[i] & b);
        if (cells.length < 2) continue;
        for (const [line, base] of [[ROW, 0], [COL, 9]]) {
          if (!cells.every(i => line[i] === line[cells[0]])) continue;
          const u = base + line[cells[0]];
          const elim = elimOf(open(u).filter(i => BOX[i] !== x), b);
          if (elim.length) steps.push({ kind: 'pointing', digit: d, box: 18 + x, unit: u, cells, elim });
        }
      }
      // Réclamation : dans une ligne ou une colonne, le chiffre n'est possible que dans un bloc.
      for (let u = 0; u < 18; u++) {
        const cells = open(u).filter(i => cand[i] & b);
        if (cells.length < 2 || !cells.every(i => BOX[i] === BOX[cells[0]])) continue;
        const box = 18 + BOX[cells[0]];
        const elim = elimOf(open(box).filter(i => !UNITS[u].includes(i)), b);
        if (elim.length) steps.push({ kind: 'claiming', digit: d, box, unit: u, cells, elim });
      }
    }

    for (let u = 0; u < 27; u++) {
      const cells = open(u);
      // Paires et triplets nus : k cases dont les candidats se limitent aux mêmes k chiffres.
      for (const k of [2, 3]) {
        const pool = cells.filter(i => POP[cand[i]] >= 2 && POP[cand[i]] <= k);
        for (const picked of subsets(pool, k)) {
          let mask = 0;
          for (const i of picked) mask |= cand[i];
          if (POP[mask] !== k) continue;
          const elim = elimOf(cells.filter(i => !picked.includes(i)), mask);
          if (elim.length) steps.push({ kind: k === 2 ? 'nakedPair' : 'nakedTriple', digits: digitsOf(mask), unit: u, cells: picked, elim });
        }
      }
      // Paire cachée : deux chiffres qui ne peuvent aller que dans les deux mêmes cases.
      const spots = {};
      for (let d = 1; d <= 9; d++) {
        const where = cells.filter(i => cand[i] & bit(d));
        if (where.length === 2) spots[d] = where;
      }
      for (const [d1, d2] of subsets(Object.keys(spots).map(Number), 2)) {
        const [a, b] = spots[d1];
        if (spots[d2][0] !== a || spots[d2][1] !== b) continue;
        const keep = bit(d1) | bit(d2);
        const elim = [a, b].filter(i => cand[i] & ~keep).map(i => [i, cand[i] & ~keep]);
        if (elim.length) steps.push({ kind: 'hiddenPair', digits: [d1, d2], unit: u, cells: [a, b], elim });
      }
    }

    // Hidden triple: three digits that only fit in the same three cells.
    for (let u = 0; u < 27; u++) {
      const cells = open(u);
      if (cells.length <= 3) continue;
      const spots = {};
      for (let d = 1; d <= 9; d++) {
        const where = cells.filter(i => cand[i] & bit(d));
        if (where.length === 2 || where.length === 3) spots[d] = where;
      }
      for (const ds of subsets(Object.keys(spots).map(Number), 3)) {
        const where = [...new Set(ds.flatMap(d => spots[d]))];
        if (where.length !== 3) continue;
        const elim = elimOf(where, ALL & ~ds.reduce((m, d) => m | bit(d), 0));
        if (elim.length) steps.push({ kind: 'hiddenTriple', digits: ds, unit: u, cells: where, elim });
      }
    }

    // X-Wing : sur deux lignes, le chiffre n'est possible que dans les deux mêmes colonnes (ou l'inverse).
    for (let d = 1; d <= 9; d++) {
      const b = bit(d);
      for (const [base, cover, pos] of [[0, 9, COL], [9, 0, ROW]]) {
        const lines = [];
        for (let u = 0; u < 9; u++) {
          const cells = open(base + u).filter(i => cand[i] & b);
          if (cells.length === 2) lines.push({ u: base + u, cells, at: cells.map(i => pos[i]) });
        }
        for (const [l1, l2] of subsets(lines, 2)) {
          if (l1.at[0] !== l2.at[0] || l1.at[1] !== l2.at[1]) continue;
          const corners = l1.cells.concat(l2.cells);
          const covers = l1.at.map(c => cover + c);
          const elim = elimOf(covers.flatMap(cu => open(cu)).filter(i => !corners.includes(i)), b);
          if (elim.length) steps.push({ kind: 'xWing', digit: d, lines: [l1.u, l2.u], covers, cells: corners, elim });
        }
      }
    }

    // Y-Wing: whichever of its two digits the pivot takes, one of the wings becomes `digit`.
    const pairs = [];
    for (let i = 0; i < 81; i++) if (!values[i] && POP[cand[i]] === 2) pairs.push(i);
    for (const pivot of pairs) {
      const wings = PEERS[pivot].filter(i => !values[i] && POP[cand[i]] === 2 && POP[cand[i] & cand[pivot]] === 1);
      for (const [a, b] of subsets(wings, 2)) {
        const z = cand[a] & cand[b] & ~cand[pivot];
        if (!z || (cand[a] & cand[pivot]) === (cand[b] & cand[pivot])) continue;
        const elim = elimOf(PEERS[a].filter(i => i !== pivot && !values[i] && PEERS[b].includes(i)), z);
        if (elim.length) steps.push({ kind: 'yWing', digit: DIGIT[z], pivot, wings: [a, b], cells: [pivot, a, b], digits: digitsOf(cand[pivot]), elim });
      }
    }

    // Swordfish: the X-Wing pattern over three lines.
    for (let d = 1; d <= 9; d++) {
      const b = bit(d);
      for (const [base, cover, pos] of [[0, 9, COL], [9, 0, ROW]]) {
        const lines = [];
        for (let u = 0; u < 9; u++) {
          const cells = open(base + u).filter(i => cand[i] & b);
          if (cells.length === 2 || cells.length === 3) lines.push({ u: base + u, cells });
        }
        for (const picked of subsets(lines, 3)) {
          const cells = picked.flatMap(l => l.cells);
          const at = [...new Set(cells.map(i => pos[i]))].sort((x, y) => x - y);
          if (at.length !== 3) continue;
          const covers = at.map(c => cover + c);
          const elim = elimOf(covers.flatMap(cu => open(cu)).filter(i => !cells.includes(i)), b);
          if (elim.length) steps.push({ kind: 'swordfish', digit: d, lines: picked.map(l => l.u), covers, cells, elim });
        }
      }
    }
    return steps;
  }

  function applyStep(cand, step) {
    const next = cand.slice();
    for (const [i, mask] of step.elim) next[i] &= ~mask;
    return next;
  }

  // Recherche en largeur : d'abord sans élimination, puis avec une, puis deux.
  function findHint(values, only) {
    const base = baseCandidates(values);
    let layer = [{ cand: base, steps: [] }];
    for (let depth = 0; depth <= HINT_DEPTH; depth++) {
      const found = [];
      for (const node of layer) {
        for (const s of singles(values, node.cand, only)) found.push({ ...s, steps: node.steps });
        if (found.length) break;
      }
      if (found.length) return found;
      if (depth === HINT_DEPTH) break;
      const next = [];
      for (const node of layer) {
        for (const step of eliminationSteps(values, node.cand)) next.push({ cand: applyStep(node.cand, step), steps: node.steps.concat([step]) });
      }
      layer = next;
    }
    return [];
  }

  /* ---------- Proof by contradiction ---------- */

  // Supposes `digit` in `cell` and follows the forced placements (singles only) until the grid breaks.
  // Returns the placements that matter, in order, and what breaks, or null when nothing does:
  //   { trace: [{ cell, digit, type: 'naked' | 'hidden', unit }], dead: { cell } | { unit, digit } }
  function refute(values, base, cell, digit) {
    const v = values.slice(), cand = base.slice();
    const placed = [];                        // [0] is the supposition itself
    const cause = new Int16Array(729).fill(-1); // placement that ruled a candidate out
    const place = (i, d, how) => {
      const n = placed.push({ cell: i, digit: d, ...how }) - 1;
      for (let e = 1; e <= 9; e++) if (e !== d && (cand[i] & bit(e))) cause[i * 9 + e - 1] = n;
      v[i] = d; cand[i] = 0;
      for (const p of PEERS[i]) {
        if (!v[p] && (cand[p] & bit(d))) { cand[p] &= ~bit(d); cause[p * 9 + d - 1] = n; }
      }
    };
    const cellCauses = (i, except) => digitsOf(base[i]).filter(d => d !== except).map(d => cause[i * 9 + d - 1]);
    const unitCauses = (u, d, except) => UNITS[u].filter(i => i !== except && (base[i] & bit(d))).map(i => cause[i * 9 + d - 1]);

    const finish = (dead, causes) => {
      const needed = new Set(), todo = causes.slice();
      while (todo.length) {
        const n = todo.pop();
        if (n <= 0 || needed.has(n)) continue;
        needed.add(n);
        const { cell: i, digit: d, type, unit } = placed[n];
        // Only what was ruled out before this placement counts as its reason.
        todo.push(...(type === 'naked' ? cellCauses(i, d) : unitCauses(unit, d, i)).filter(m => m < n));
      }
      return { trace: [...needed].sort((a, b) => a - b).map(n => placed[n]), dead };
    };

    place(cell, digit, {});
    for (;;) {
      // Everything forced at this point is placed together: this keeps the proof short.
      const forced = new Map();
      for (let i = 0; i < 81; i++) {
        if (v[i]) continue;
        if (!cand[i]) return finish({ cell: i }, cellCauses(i, 0));
        if (POP[cand[i]] === 1) forced.set(i, { digit: DIGIT[cand[i]], how: { type: 'naked' } });
      }
      for (let u = 0; u < 27; u++) {
        for (let d = 1; d <= 9; d++) {
          let where = -1, n = 0, there = false;
          for (const i of UNITS[u]) {
            if (v[i] === d) { there = true; break; }
            if (cand[i] & bit(d)) { where = i; n++; }
          }
          if (there) continue;
          if (!n) return finish({ unit: u, digit: d }, unitCauses(u, d, -1));
          if (n === 1 && !forced.has(where)) forced.set(where, { digit: d, how: { type: 'hidden', unit: u } });
        }
      }
      if (!forced.size) return null;
      for (const [i, f] of forced) if (cand[i] & bit(f.digit)) place(i, f.digit, f.how);
    }
  }

  // Finds the digit that takes the least work to prove by ruling out every alternative by contradiction.
  function findByContradiction(values, solution, only = -1) {
    const base = baseCandidates(values);
    const memo = new Map();
    const refutation = (i, d) => {
      const key = i * 9 + d - 1;
      if (!memo.has(key)) memo.set(key, refute(values, base, i, d));
      return memo.get(key);
    };
    let best = null;
    const consider = (cell, single, others) => {
      let cost = 0;
      const steps = [];
      for (const [i, d] of others) {
        const r = refutation(i, d);
        if (!r) return;
        cost += 2 + r.trace.length;
        if (best && cost >= best.cost) return;
        steps.push({ kind: 'contradiction', cell: i, digit: d, ...r, cells: [i], elim: [[i, bit(d)]] });
      }
      best = { cost, hint: { cell, digit: solution[cell], single, steps } };
    };
    for (let i = 0; i < 81; i++) {
      if (values[i] || (only >= 0 && i !== only)) continue;
      const d = solution[i];
      for (const unit of [18 + BOX[i], ROW[i], 9 + COL[i]]) {
        consider(i, { type: 'hidden', unit }, UNITS[unit].filter(j => j !== i && (base[j] & bit(d))).map(j => [j, d]));
      }
      consider(i, { type: 'naked' }, digitsOf(base[i]).filter(e => e !== d).map(e => [i, e]));
    }
    return best && best.hint;
  }

  // Digits already on the grid that the last deduction relies on, so that the screen can point at them.
  function witnesses(values, hint) {
    const { cell, digit, single } = hint;
    if (single.type === 'naked') {
      const base = baseCandidates(values)[cell];
      return digitsOf(ALL & ~base).map(d => PEERS[cell].find(p => values[p] === d));
    }
    // The fewest digits that rule out every other empty cell of the unit, greedily.
    let left = UNITS[single.unit].filter(i => i !== cell && !values[i] && PEERS[i].some(p => values[p] === digit));
    const out = [];
    while (left.length) {
      let pick = -1, most = 0;
      for (let p = 0; p < 81; p++) {
        if (values[p] !== digit) continue;
        const n = left.filter(i => PEERS[i].includes(p)).length;
        if (n > most) { most = n; pick = p; }
      }
      out.push(pick);
      left = left.filter(i => !PEERS[i].includes(pick));
    }
    return out;
  }

  // `values`: the current grid without its wrong digits. `prefer`: the cell chosen by the player, or -1.
  function explain(values, solution, prefer = -1) {
    // Safeguard: only deductions that give the digit of the solution.
    const pick = list => list.find(h => h.digit === solution[h.cell]) || null;
    const wanted = prefer >= 0 && !values[prefer];
    let hint = (wanted && pick(findHint(values, prefer))) || null;
    if (!hint) {
      hint = pick(findHint(values, -1));
      if (hint && wanted) hint.notPreferred = true;
    }
    if (!hint && wanted) hint = findByContradiction(values, solution, prefer);
    if (!hint) {
      hint = findByContradiction(values, solution);
      if (hint && wanted) hint.notPreferred = true;
    }
    if (hint) hint.because = witnesses(values, hint);
    return hint;
  }

  /* ---------- Niveaux ---------- */

  const LEVELS = {
    // `floor`: fewest digits given per row or column, per box, and of each digit. `accept` gets the hardest
    // technique needed, and whether scanning the boxes is enough.
    facile:     { minClues: [38, 42], maxLevel: 2, floor: { line: 3, box: 3, digit: 3 }, accept: (l, boxes) => boxes },
    moyen:      { minClues: [30, 34], maxLevel: 2, floor: { line: 2, box: 2, digit: 2 }, accept: (l, boxes) => l <= 2 && !boxes },
    difficile:  { minClues: [0, 0],   maxLevel: 4, floor: { line: 1, box: 2, digit: 1 }, accept: l => l === 3 || l === 4 },
    expert:     { minClues: [0, 0],   maxLevel: 5, floor: { line: 1, box: 2, digit: 1 }, accept: l => l === 5 },
    // Needs chains, but can always be finished by logic: no guessing.
    diabolique: { minClues: [0, 0],   maxLevel: 6, floor: { line: 1, box: 2, digit: 1 }, accept: l => l === 6 },
    impossible: { curated: true },
  };

  // Grilles parmi les plus dures jamais publiées (AI Escargot, Easter Monster, Golden Nugget,
  // grilles d'Arto Inkala…). Chacune n'est jamais servie telle quelle : voir `disguise`.
  const HARDEST = [
    '800000000003600000070090200050007000000045700000100030001000068008500010090000400',
    '100007090030020008009600500005300900010080002600004000300000010040000007007000300',
    '100000002090400050006000700050903000000070000000850040700000600030009080002000001',
    '000000039000001005003050800008090006070002000100400000009080050020000600400700000',
    '005300000800000020070010500400005300010070006003200080060500009004000030000009700',
    '120400300300010050006000100700090000040603000003002000500080700007000005000000098',
  ];

  // Mélange une grille sans changer sa difficulté : chiffres renommés, lignes permutées dans
  // leur bande, bandes permutées, idem pour les colonnes, et transposition éventuelle.
  function disguise(puzzle, solution) {
    const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const lines = () => shuffle([0, 1, 2]).flatMap(b => shuffle([0, 1, 2]).map(r => b * 3 + r));
    const rows = lines(), cols = lines();
    const flip = Math.random() < 0.5;
    const map = grid => grid.map((_, k) => {
      let r = rows[ROW[k]], c = cols[COL[k]];
      if (flip) [r, c] = [c, r];
      const d = grid[r * 9 + c];
      return d ? digits[d - 1] : 0;
    });
    return { puzzle: map(puzzle), solution: map(solution) };
  }

  function curated() {
    const base = HARDEST[Math.floor(Math.random() * HARDEST.length)].split('').map(Number);
    const { puzzle, solution } = disguise(base, solve(base));
    return { puzzle, solution, level: 7, clues: puzzle.filter(Boolean).length, difficulty: 'impossible' };
  }

  // Plus la valeur est petite, plus la grille est proche du niveau demandé.
  function distance(name, level, clues, wanted) {
    const target = { facile: 1.5, moyen: 2, difficile: 3.5, expert: 5, diabolique: 6 }[name];
    return Math.abs(level - target) * 10 + (wanted ? Math.abs(clues - wanted) : 0);
  }

  function generate(name, timeBudgetMs = 2500) {
    const cfg = LEVELS[name] || LEVELS.moyen;
    if (cfg.curated) return curated();
    const start = Date.now();
    let best = null;
    do {
      const [lo, hi] = cfg.minClues;
      const wanted = lo ? lo + Math.floor(Math.random() * (hi - lo + 1)) : 0;
      const solution = randomSolution();
      const puzzle = carve(solution, wanted, cfg.floor);
      const { level } = rate(puzzle, cfg.maxLevel);
      const clues = puzzle.filter(Boolean).length;
      if (UNITS.every(u => u.some(i => !puzzle[i])) && cfg.accept(level, level <= 2 && solvedByBoxes(puzzle))) return { puzzle, solution, level, clues, difficulty: name };
      const score = distance(name, level, clues, wanted);
      if (!best || score < best.score) best = { puzzle, solution, level, clues, difficulty: name, score };
    } while (Date.now() - start < timeBudgetMs);
    delete best.score;
    return best;
  }

  /* ---------- Finding the wrong digits of a grid ---------- */

  // Can the grid be completed? true, false, or null when `most` steps were not enough to tell. Besides the cell with
  // the fewest digits it looks at the digit with the fewest places, which exposes a contradiction much sooner.
  function feasible(cells, most) {
    const g = cells.slice(), used = new Uint16Array(27);
    for (let i = 0; i < 81; i++) {
      if (!g[i]) continue;
      const b = bit(g[i]);
      if ((used[ROW[i]] | used[9 + COL[i]] | used[18 + BOX[i]]) & b) return false;
      used[ROW[i]] |= b; used[9 + COL[i]] |= b; used[18 + BOX[i]] |= b;
    }
    const open = i => (g[i] ? 0 : ALL & ~(used[ROW[i]] | used[9 + COL[i]] | used[18 + BOX[i]]));
    let steps = 0;
    function rec() {
      if (++steps > most) return null;
      let moves = null, fewest = 10;
      for (let i = 0; i < 81 && fewest > 1; i++) {
        if (g[i]) continue;
        const m = open(i);
        if (POP[m] < fewest) { fewest = POP[m]; moves = digitsOf(m).map(d => [i, d]); }
      }
      if (!moves) return true;
      for (let u = 0; u < 27 && fewest > 1; u++) for (let d = 1; d <= 9 && fewest > 1; d++) {
        if (used[u] & bit(d)) continue;
        const places = UNITS[u].filter(i => open(i) & bit(d));
        if (places.length < fewest) { fewest = places.length; moves = places.map(i => [i, d]); }
      }
      for (const [i, d] of moves) {
        const b = bit(d), units = [ROW[i], 9 + COL[i], 18 + BOX[i]];
        g[i] = d;
        for (const u of units) used[u] |= b;
        const end = rec();
        if (end !== false) return end;
        g[i] = 0;
        for (const u of units) used[u] &= ~b;
      }
      return false;
    }
    return rec();
  }

  // `givens` has no solution: which digits are to blame? Looks for small groups of digits whose removal makes the
  // grid solvable again. A group must hit every contradiction, so only the digits of one contradiction need to be
  // tried at each step. `written` (digits the player found, 0 elsewhere) tells the groups apart: the best one rejects
  // the fewest digits in all, its own and the written ones that no longer fit.
  // Returns { cells, count, sure }. When sure, `cells` are the digits to remove: one group rejects no written digit
  // and at least two fewer than any other, or is the only one. Otherwise they are the suspects, `count` of which are
  // wrong or more. `cells` is empty when nothing is wrong or when the search took too long.
  function culprits(givens, written = [], { most = 4, budgetMs = 1200 } = {}) {
    const limit = Date.now() + budgetMs, g = givens.slice();
    let late = false;
    const solvable = () => {
      const answer = feasible(g, 3000);
      if (answer === null || Date.now() > limit) late = true;
      return answer !== false;
    };
    if (solvable()) return { cells: [], count: 0, sure: false };

    // Digits that contradict each other, none of them being superfluous.
    function contradiction() {
      for (let i = 0; i < 81; i++) if (g[i]) for (const p of PEERS[i]) if (g[p] === g[i]) return [i, p];
      const kept = g.slice(), core = [];
      for (let i = 0; i < 81; i++) {
        if (!g[i]) continue;
        g[i] = 0;
        // When it is too long to tell, the digit stays: the contradiction is only a little larger than needed.
        if (feasible(g, 60) !== false) { g[i] = kept[i]; core.push(i); }
      }
      for (let i = 0; i < 81; i++) g[i] = kept[i];
      return core;
    }

    const rejected = group => {
      const p = givens.slice();
      let n = group.length;
      for (const i of group) p[i] = 0;
      for (let i = 0; i < 81; i++) {
        if (!written[i] || p[i]) continue;
        p[i] = written[i];
        if (feasible(p, 1000) === false) { p[i] = 0; n++; }
      }
      return n;
    };

    const found = new Map(), seen = new Set();
    let least = Infinity;
    function remove(group, left) {
      const key = group.slice().sort((a, b) => a - b).join();
      if (late || seen.has(key)) return;
      seen.add(key);
      if (group.length && solvable()) {
        if (late || found.has(key)) return;
        const cost = rejected(group);
        least = Math.min(least, cost);
        found.set(key, { group: group.slice().sort((a, b) => a - b), cost });
        return;
      }
      if (!left) return;
      for (const i of contradiction()) {
        const d = g[i];
        g[i] = 0;
        remove([...group, i], left - 1);
        g[i] = d;
      }
    }
    // A larger group is worth trying only while it could still reject fewer digits.
    for (let size = 1; size <= most && size < least && !late; size++) {
      seen.clear();
      remove([], size);
    }
    const ranked = [...found.values()].sort((a, b) => a.cost - b.cost), best = ranked[0];
    if (!best) return { cells: [], count: 0, sure: false };
    const sure = !late && best.cost === best.group.length && (ranked.length === 1 || ranked[1].cost >= best.cost + 2);
    const suspects = sure ? [best] : ranked.filter(r => r.cost === best.cost);
    const cells = [...new Set(suspects.flatMap(r => r.group))].sort((a, b) => a - b);
    return { cells, count: Math.min(...suspects.map(r => r.group.length)), sure };
  }

  // `givens` has a solution, but it rejects several written digits. One misread printed digit may explain them all:
  // returns the printed digits without which every written digit fits.
  function misread(givens, written) {
    const all = givens.map((d, i) => d || written[i]);
    if (feasible(all, 3000) !== false) return [];
    return [...all.keys()].filter(i => givens[i] && feasible(all.map((d, k) => (k === i ? 0 : d)), 3000));
  }

  root.SudokuEngine = {
    ROW, COL, BOX, PEERS, UNITS,
    LEVELS: Object.keys(LEVELS),
    generate, rate, solvedByBoxes, solve, countSolutions, disguise, HARDEST, explain, culprits, misread,
    countBits: m => POP[m & ALL],
  };
})(typeof self !== 'undefined' ? self : globalThis);
