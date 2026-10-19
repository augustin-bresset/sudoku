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

  // Retire des chiffres (par paires symétriques) tant que la solution reste unique.
  function carve(solution, minClues) {
    const p = solution.slice();
    let clues = 81;
    for (const i of shuffle([...Array(81).keys()])) {
      if (clues <= minClues) break;
      if (!p[i]) continue;
      const j = 80 - i;
      const si = p[i], sj = p[j];
      p[i] = 0; p[j] = 0;
      const removed = (i === j || !sj) ? 1 : 2;
      if (clues - removed < minClues || countSolutions(p, 2) !== 1) {
        p[i] = si; p[j] = sj;
      } else {
        clues -= removed;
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

  /* ---------- Niveaux ---------- */

  const LEVELS = {
    facile:     { minClues: [38, 42], maxLevel: 2, accept: l => l <= 2 },
    moyen:      { minClues: [30, 33], maxLevel: 2, accept: l => l <= 2 },
    difficile:  { minClues: [0, 0],   maxLevel: 4, accept: l => l === 3 || l === 4 },
    expert:     { minClues: [0, 0],   maxLevel: 5, accept: l => l === 5 },
    diabolique: { minClues: [0, 0],   maxLevel: 6, accept: l => l === 7 },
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
    const target = { facile: 1.5, moyen: 2, difficile: 3.5, expert: 5, diabolique: 7 }[name];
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
      const puzzle = carve(solution, wanted);
      const { level } = rate(puzzle, cfg.maxLevel);
      const clues = puzzle.filter(Boolean).length;
      if (cfg.accept(level)) return { puzzle, solution, level, clues, difficulty: name };
      const score = distance(name, level, clues, wanted);
      if (!best || score < best.score) best = { puzzle, solution, level, clues, difficulty: name, score };
    } while (Date.now() - start < timeBudgetMs);
    delete best.score;
    return best;
  }

  root.SudokuEngine = {
    ROW, COL, BOX, PEERS, UNITS,
    LEVELS: Object.keys(LEVELS),
    generate, rate, solve, countSolutions, disguise, HARDEST,
    countBits: m => POP[m & ALL],
  };
})(typeof self !== 'undefined' ? self : globalThis);
