(() => {
  'use strict';

  const E = window.SudokuEngine;
  const $ = sel => document.querySelector(sel);
  const bit = d => 1 << (d - 1);

  // Difficulté de 1 à 6 ; noms et descriptions sont dans js/i18n.js.
  const LEVELS = { facile: 1, moyen: 2, difficile: 3, expert: 4, diabolique: 5, impossible: 6 };

  const KEYS = {
    game: 'sudoku.game.v1', settings: 'sudoku.settings.v1', stats: 'sudoku.stats.v1',
    pool: 'sudoku.pool.v2', history: 'sudoku.history.v1',
  };
  const MAX_ERRORS = 3;
  const MAX_HINTS = 1;
  const MAX_HISTORY = 500;
  const store = {
    get(key, fallback) {
      try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
      catch { return fallback; }
    },
    // Returns false when nothing could be written (storage full or unavailable).
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
    del(key) { try { localStorage.removeItem(key); } catch { /* idem */ } },
  };

  store.del('sudoku.pool.v1'); // puzzles made in advance with the former, lopsided generator

  const settings = Object.assign(
    { showErrors: true, errorLimit: true, highlightSame: true, autoNotes: true, showTimer: true, handDigits: false, theme: 'auto' },
    store.get(KEYS.settings, {})
  );
  const stats = store.get(KEYS.stats, {});

  /* ---------- Langue ---------- */

  const lang = () => settings.lang || ((navigator.language || 'fr').toLowerCase().startsWith('fr') ? 'fr' : 'en');
  function t(key, vars) {
    const text = (window.I18N[lang()] || {})[key] ?? window.I18N.fr[key] ?? key;
    return typeof text === 'function' ? text(vars) : text;
  }
  const levelName = id => t('level.' + id);
  let dateFormat;

  function applyLanguage() {
    document.documentElement.lang = lang();
    for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
    for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
    dateFormat = new Intl.DateTimeFormat(lang() === 'fr' ? 'fr-FR' : 'en-GB',
      { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  const past = store.get(KEYS.history, []); // parties terminées, la plus récente d'abord

  let game = store.get(KEYS.game, null);
  if (game && (!game.solution || game.done)) game = null;
  let selected = -1;
  let hintShown = null; // indice dont l'explication est affichée
  let notesMode = false;
  let paused = false;
  let screen = 'home';
  let lastTick = performance.now();
  let lastSave = 0;

  /* ---------- Utilitaires ---------- */

  function formatTime(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const pad = n => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  }

  function spokenTime(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h) return `${h} h ${m} min`;
    if (m) return `${m} min ${sec} s`;
    return `${sec} s`;
  }

  let toastTimer = 0;
  function toast(text, ms = 2200) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function ask(text, confirmLabel) {
    const dlg = $('#confirm');
    $('#confirm-text').textContent = text;
    $('#confirm-yes').textContent = confirmLabel;
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise(resolve => {
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true });
    });
  }

  const limitOn = () => settings.errorLimit && settings.showErrors;
  const toCells = s => s.split('').map(Number);

  // Une partie ne compte pour les records de vitesse que gagnée sans erreur et sans aide.
  const clean = g => g.errors === 0 && g.hints === 0;

  // Inscrit la partie en cours dans l'historique et met à jour les statistiques du niveau.
  function record(result) {
    const s = stats[game.level] || { won: 0 };
    s.played = (s.played ?? s.won) + 1;
    let isRecord = false;
    if (result === 'won') {
      s.won++;
      // A photographed puzzle has no known level: no speed record.
      if (clean(game) && game.level !== 'photo') {
        isRecord = !s.record || game.elapsed < s.record;
        if (isRecord) s.record = game.elapsed;
      }
    }
    stats[game.level] = s;
    store.set(KEYS.stats, stats);
    past.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      level: game.level,
      puzzle: game.puzzle.join(''),
      solution: game.solution.join(''),
      result,
      time: Math.round(game.elapsed),
      errors: game.errors,
      hints: game.hints,
      date: Date.now(),
    });
    if (past.length > MAX_HISTORY) past.length = MAX_HISTORY;
    store.set(KEYS.history, past);
    return { isRecord, stats: s };
  }

  // Grilles perdues ou abandonnées et jamais réussies depuis, une seule fois chacune.
  function toRetry() {
    const won = new Set(past.filter(h => h.result === 'won').map(h => h.puzzle));
    const current = game && !game.done ? game.puzzle.join('') : '';
    const seen = new Set();
    return past.filter(h => {
      if (won.has(h.puzzle) || h.puzzle === current || seen.has(h.puzzle)) return false;
      seen.add(h.puzzle);
      return true;
    });
  }

  function save() {
    lastSave = performance.now();
    if (game && game.scan) photos.sync(game);
    if (game && !game.done) store.set(KEYS.game, game);
    else store.del(KEYS.game);
  }

  /* ---------- Thème ---------- */

  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const systemBars = native && window.Capacitor.Plugins ? window.Capacitor.Plugins.SystemBars : null;

  function applyTheme() {
    const root = document.documentElement;
    if (settings.theme === 'auto') delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
    const page = getComputedStyle(root).getPropertyValue('--page').trim();
    document.querySelector('meta[name="theme-color"]').setAttribute('content', page);
    const dark = settings.theme === 'dark' || (settings.theme === 'auto' && darkQuery.matches);
    // Icônes claires sur fond sombre (DARK) ou foncées sur fond clair (LIGHT).
    if (systemBars) systemBars.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
  }
  darkQuery.addEventListener('change', applyTheme);

  /* ---------- Construction de la grille et du pavé ---------- */

  const board = $('#board');
  const cells = [];
  for (let i = 0; i < 81; i++) {
    const r = E.ROW[i], c = E.COL[i];
    const el = document.createElement('button');
    el.className = 'cell';
    if (c === 2 || c === 5) el.classList.add('c-box');
    if (c === 8) el.classList.add('c-edge');
    if (r === 2 || r === 5) el.classList.add('r-box');
    if (r === 8) el.classList.add('r-edge');
    // Légère inclinaison propre à chaque case : l'écriture à la main n'est jamais droite.
    el.style.setProperty('--tilt', `${((i * 37) % 7) - 3}deg`);
    el.dataset.i = i;
    const val = document.createElement('span');
    val.className = 'val';
    const notes = document.createElement('span');
    notes.className = 'notes';
    const marks = [];
    for (let d = 1; d <= 9; d++) {
      const m = document.createElement('i');
      notes.appendChild(m);
      marks.push(m);
    }
    el.append(val, notes);
    board.appendChild(el);
    cells.push({ el, val, notes, marks });
  }

  const pad = $('#pad');
  const keys = [];
  for (let d = 1; d <= 9; d++) {
    const k = document.createElement('button');
    k.className = 'key';
    k.dataset.d = d;
    k.innerHTML = `<span class="key-d">${d}</span><span class="key-n"></span>`;
    pad.appendChild(k);
    keys.push({ el: k, count: k.lastChild });
  }

  /* ---------- Partie ---------- */

  const isLocked = i => game.puzzle[i] !== 0 || game.hinted[i];
  const snapshot = i => [i, game.values[i], game.notes[i], game.hinted[i] ? 1 : 0];

  function commit(changes) {
    if (!changes.length) return;
    game.history.push(changes);
    if (game.history.length > 500) game.history.shift();
  }

  /* ---------- Génération en arrière-plan ---------- */

  // Une grille d'avance pour les niveaux longs à générer, prête dès qu'on touche le niveau.
  const POOLED = ['expert', 'diabolique'];
  const pool = store.get(KEYS.pool, {});
  let generating = false;

  function generateAsync(level) {
    return new Promise(resolve => {
      let worker;
      try { worker = new Worker('js/worker.js'); } catch { worker = null; }
      if (!worker) { setTimeout(() => resolve(E.generate(level, 20000)), 30); return; }
      worker.onmessage = e => { worker.terminate(); resolve(e.data); };
      worker.onerror = () => { worker.terminate(); resolve(E.generate(level, 20000)); };
      worker.postMessage({ level });
    });
  }

  const refilling = new Set();
  function refillPool() {
    for (const level of POOLED) {
      if (pool[level] || refilling.has(level)) continue;
      refilling.add(level);
      generateAsync(level).then(g => {
        refilling.delete(level);
        pool[level] = g;
        store.set(KEYS.pool, pool);
      });
    }
  }

  async function startLevel(level) {
    if (generating) return;
    let g = pool[level];
    if (g) {
      delete pool[level];
      store.set(KEYS.pool, pool);
    } else {
      generating = true;
      const loading = $('#loading');
      const slow = setTimeout(() => { loading.hidden = false; }, 150);
      g = await generateAsync(level);
      clearTimeout(slow);
      loading.hidden = true;
      generating = false;
    }
    newGame(level, g);
    setTimeout(refillPool, 1000);
  }

  // A photographed puzzle keeps its progress in its own list: leaving it loses nothing.
  const wouldLose = () => !!game && !game.done && game.history.length > 0 && !game.scan;

  // `state`: progress of a photographed puzzle ({ scan, values, notes... }).
  function newGame(level, g, state = {}) {
    hideHintPanel();
    if (game && !game.done && game.scan) { tick(); save(); }
    if (wouldLose()) { tick(); record('abandoned'); }
    game = {
      level,
      puzzle: g.puzzle,
      solution: g.solution,
      values: g.puzzle.slice(),
      notes: new Array(81).fill(0),
      hinted: new Array(81).fill(false),
      errors: 0,
      hints: 0,
      elapsed: 0,
      history: [],
      done: false,
      ...state,
    };
    selected = -1;
    notesMode = false;
    paused = false;
    save();
    openGame();
  }

  function openGame() {
    paused = false;
    lastTick = performance.now();
    showScreen('game');
    render();
  }

  // Retire `d` des notes des voisins de `i` en mémorisant l'état d'avant.
  function clearPeerNotes(i, d, changes) {
    if (!settings.autoNotes) return;
    for (const p of E.PEERS[i]) {
      if (game.notes[p] & bit(d)) {
        changes.push(snapshot(p));
        game.notes[p] &= ~bit(d);
      }
    }
  }

  function input(d) {
    if (game && game.lost) { toast(t('toast.lost')); return; }
    if (!game || game.done || paused) return;
    if (selected < 0) { toast(t('toast.selectCell')); return; }
    const i = selected;
    if (isLocked(i)) return;

    if (notesMode) {
      if (game.values[i]) { toast(t('toast.eraseFirst')); return; }
      commit([snapshot(i)]);
      game.notes[i] ^= bit(d);
    } else {
      const current = game.values[i];
      if (current === d) return;
      if (settings.showErrors && current && current === game.solution[i]) return;
      const changes = [snapshot(i)];
      game.values[i] = d;
      game.notes[i] = 0;
      clearPeerNotes(i, d, changes);
      commit(changes);
      if (d !== game.solution[i]) {
        if (settings.showErrors) {
          game.errors++;
          animate(i, 'shake', 400);
          if (navigator.vibrate) navigator.vibrate(60);
          if (limitOn() && game.errors >= MAX_ERRORS) { lose(); return; }
        } else {
          animate(i, 'inked', 260);
        }
      } else {
        animate(i, 'inked', 260);
        flashCompleted(i);
      }
    }
    save();
    render();
    checkEnd();
  }

  function erase() {
    if (!game || game.done || paused || selected < 0) return;
    const i = selected;
    if (isLocked(i) || (!game.values[i] && !game.notes[i])) return;
    commit([snapshot(i)]);
    game.values[i] = 0;
    game.notes[i] = 0;
    save();
    render();
  }

  function undo() {
    if (!game || game.done || paused) return;
    const changes = game.history.pop();
    if (!changes) return;
    selected = changes[0][0];
    for (let k = changes.length - 1; k >= 0; k--) {
      const [i, v, n, h] = changes[k];
      game.values[i] = v;
      game.notes[i] = n;
      game.hinted[i] = !!h;
    }
    save();
    render();
  }

  function candidates(i) {
    let used = 0;
    for (const p of E.PEERS[i]) if (game.values[p]) used |= bit(game.values[p]);
    return ~used & 0x1ff;
  }

  async function askHint() {
    if (!game || game.done || paused) return;
    if (game.hints >= MAX_HINTS) { toast(t('toast.hintUsed')); return; }
    const ok = await ask(t('ask.hint'), t('ask.hint.ok'));
    if (ok) hint();
  }

  // Choisit la case de l'indice et prépare son explication.
  function findHint() {
    const open = [];
    for (let k = 0; k < 81; k++) if (!isLocked(k) && game.values[k] !== game.solution[k]) open.push(k);
    if (!open.length) return null;
    const isWrong = k => game.values[k] && game.values[k] !== game.solution[k];
    const prefer = open.includes(selected) ? selected : -1;

    // Erreurs invisibles (affichage des erreurs désactivé) : on corrige d'abord un chiffre faux.
    const wrong = open.filter(isWrong);
    if (wrong.length && !settings.showErrors) {
      const cell = wrong.includes(prefer) ? prefer : wrong[0];
      return { cell, digit: game.solution[cell], wrong: game.values[cell], kind: 'wrong' };
    }
    // La déduction part des chiffres justes uniquement : un chiffre faux fausserait le raisonnement.
    const values = game.values.map((v, k) => (isWrong(k) ? 0 : v));
    const explained = E.explain(values, game.solution, prefer);
    if (explained) return { ...explained, kind: 'logic', lastCell: isLastCell(values, explained) };
    const pool = open.filter(k => !game.values[k] || isWrong(k));
    const cell = prefer >= 0 ? prefer : pool[Math.floor(Math.random() * pool.length)];
    return { cell, digit: game.solution[cell], kind: 'fallback' };
  }

  function isLastCell(values, h) {
    return h.single.type === 'hidden' && !h.steps.length && E.UNITS[h.single.unit].filter(k => !values[k]).length === 1;
  }

  // Texte de l'explication et cases à surligner sur la grille.
  function describeHint(h) {
    const X = (window.I18N[lang()] || window.I18N.fr).explain;
    const lines = [];
    const keys = new Set(), area = new Set(), why = new Set(h.because || []);
    if (h.kind === 'wrong') lines.push(X.wrong(h));
    if (h.kind === 'fallback') lines.push(X.fallback);
    if (h.kind === 'logic') {
      if (h.notPreferred) lines.push(X.notPreferred);
      for (const s of h.steps) {
        lines.push(X.step(s));
        s.cells.forEach(k => keys.add(k));
      }
      if (h.single.type === 'hidden') E.UNITS[h.single.unit].forEach(k => area.add(k));
      if (h.lastCell) lines.push(X.lastCell(h));
      else if (!h.steps.length) lines.push(h.single.type === 'hidden' ? X.hidden(h) : X.naked(h));
      else lines.push(h.single.type === 'hidden' ? X.afterHidden(h) : X.afterNaked(h));
      if (!h.lastCell && h.single.type === 'hidden' && why.size) lines[lines.length - 1] += ' ' + X.because(h, [...why].sort((a, b) => a - b));
      if (h.lastCell) why.clear();
    }
    return { title: X.title(h), lines, keys, area, why };
  }

  function showHintPanel(h) {
    hintShown = h;
    const { title, lines, keys, area, why } = describeHint(h);
    $('#hint-title').textContent = title;
    const body = $('#hint-text');
    body.innerHTML = '';
    for (const line of lines) {
      const p = document.createElement('p');
      p.textContent = line;
      body.appendChild(p);
    }
    for (let k = 0; k < 81; k++) {
      cells[k].el.classList.toggle('hint-key', keys.has(k));
      cells[k].el.classList.toggle('hint-why', why.has(k));
      cells[k].el.classList.toggle('hint-area', area.has(k) && k !== h.cell);
    }
    $('#hint-panel').hidden = false;
    $('#game').classList.add('hinting');
    render();
    $('#hint-close').focus({ preventScroll: true });
  }

  function hideHintPanel() {
    if (!hintShown) return;
    hintShown = null;
    $('#hint-panel').hidden = true;
    $('#game').classList.remove('hinting');
    for (const c of cells) c.el.classList.remove('hint-key', 'hint-why', 'hint-area');
    render();
  }

  function hint() {
    if (!game || game.done || paused || game.hints >= MAX_HINTS) return;
    const h = findHint();
    if (!h) return;
    const i = h.cell;
    const d = game.solution[i];
    const changes = [snapshot(i)];
    game.values[i] = d;
    game.notes[i] = 0;
    game.hinted[i] = true;
    clearPeerNotes(i, d, changes);
    commit(changes);
    game.hints++;
    selected = i;
    animate(i, 'inked', 260);
    flashCompleted(i);
    save();
    render();
    showHintPanel(h);
    checkEnd();
  }

  function fillNotes() {
    const changes = [];
    for (let i = 0; i < 81; i++) {
      if (isLocked(i) || game.values[i]) continue;
      const c = candidates(i);
      if (c !== game.notes[i]) { changes.push(snapshot(i)); game.notes[i] = c; }
    }
    commit(changes);
    save();
    render();
  }

  function clearNotes() {
    const changes = [];
    for (let i = 0; i < 81; i++) {
      if (game.notes[i]) { changes.push(snapshot(i)); game.notes[i] = 0; }
    }
    commit(changes);
    save();
    render();
  }

  function restart() {
    Object.assign(game, {
      values: game.puzzle.slice(),
      notes: new Array(81).fill(0),
      hinted: new Array(81).fill(false),
      errors: 0, hints: 0, elapsed: 0, history: [], done: false, lost: false,
    });
    selected = -1;
    paused = false;
    save();
    render();
  }

  function unitsOf(i) {
    return [E.UNITS[E.ROW[i]], E.UNITS[9 + E.COL[i]], E.UNITS[18 + E.BOX[i]]];
  }

  function flashCompleted(i) {
    for (const unit of unitsOf(i)) {
      if (!unit.every(k => game.values[k] === game.solution[k])) continue;
      for (const k of unit) {
        const dist = Math.abs(E.ROW[k] - E.ROW[i]) + Math.abs(E.COL[k] - E.COL[i]);
        cells[k].el.style.setProperty('--delay', `${dist * 35}ms`);
        animate(k, 'flash', 700 + dist * 35);
      }
    }
  }

  const animTimers = new Map();
  function animate(i, cls, ms) {
    const el = cells[i].el;
    const key = `${i}:${cls}`;
    el.classList.remove(cls);
    void el.offsetWidth; // relance l'animation
    el.classList.add(cls);
    clearTimeout(animTimers.get(key));
    animTimers.set(key, setTimeout(() => el.classList.remove(cls), ms));
  }

  function checkEnd() {
    if (game.values.every((v, k) => v === game.solution[k])) {
      win();
    } else if (game.values.every(Boolean)) {
      toast(t('toast.fullWrong'));
    }
  }

  function lose() {
    tick();
    game.done = true;
    game.lost = true;
    selected = -1;
    record('lost');
    save();
    render();
    board.classList.remove('lost-shake');
    void board.offsetWidth;
    board.classList.add('lost-shake');
    if (navigator.vibrate) navigator.vibrate([80, 60, 160]);
    setTimeout(() => {
      $('#lost').returnValue = '';
      $('#lost').showModal();
    }, 600);
  }

  function win() {
    hideHintPanel();
    tick();
    game.done = true;
    selected = -1;
    const { isRecord, stats: s } = record('won');
    save();
    render();

    // Vague d'encre sur toute la grille, puis le bilan.
    for (let k = 0; k < 81; k++) {
      cells[k].el.style.setProperty('--delay', `${(E.ROW[k] + E.COL[k]) * 45}ms`);
      animate(k, 'flash', 1500);
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      $('#win-text').textContent = t(game.level === 'photo' ? 'win.photo' : 'win.text', { level: levelName(game.level), time: spokenTime(game.elapsed) });
      $('#win-time').textContent = formatTime(game.elapsed);
      $('#win-errors').textContent = game.errors;
      $('#win-hints').textContent = game.hints;
      $('#win-best').textContent = s.record ? formatTime(s.record) : '—';
      $('#win-record').hidden = !isRecord;
      $('#win-record').textContent = t(s.won > 1 ? 'win.newRecord' : 'win.firstRecord');
      $('#win-note').hidden = clean(game) || game.level === 'photo';
      $('#win-again').textContent = t(game.level === 'photo' ? 'photosLink' : 'newPuzzle');
      $('#win').returnValue = '';
      $('#win').showModal();
    }, reduced ? 0 : 900);
  }

  /* ---------- Rendu ---------- */

  function render() {
    if (!game) return;
    const sv = selected >= 0 ? game.values[selected] : 0;
    const sr = selected >= 0 ? E.ROW[selected] : -1;
    const sc = selected >= 0 ? E.COL[selected] : -1;
    const sb = selected >= 0 ? E.BOX[selected] : -1;
    const counts = new Array(10).fill(0);

    for (let i = 0; i < 81; i++) {
      const { el, val, notes, marks } = cells[i];
      const v = game.values[i];
      const given = game.puzzle[i] !== 0;
      const wrong = !given && v && v !== game.solution[i];
      if (v && (!settings.showErrors || !wrong)) counts[v]++;

      const cl = el.classList;
      cl.toggle('given', given);
      cl.toggle('user', !!v && !given && !game.hinted[i]);
      cl.toggle('hinted', !!game.hinted[i]);
      cl.toggle('wrong', !!wrong && settings.showErrors);
      cl.toggle('sel', i === selected);
      cl.toggle('peer', !hintShown && selected >= 0 && i !== selected &&
        (E.ROW[i] === sr || E.COL[i] === sc || E.BOX[i] === sb));
      cl.toggle('same', !hintShown && settings.highlightSame && !!sv && v === sv && i !== selected);

      val.textContent = v || '';
      const n = v ? 0 : game.notes[i];
      notes.hidden = !n;
      const noted = [];
      for (let d = 1; d <= 9; d++) {
        const on = (n & bit(d)) !== 0;
        marks[d - 1].textContent = on ? d : '';
        marks[d - 1].classList.toggle('hl', on && settings.highlightSame && sv === d);
        if (on) noted.push(d);
      }
      let state = v ? `${v}${given ? ', ' + t('cell.given') : wrong && settings.showErrors ? ', ' + t('cell.wrong') : ''}` : t('cell.empty');
      if (noted.length) state += ', ' + t('cell.notes', noted.join(' '));
      el.setAttribute('aria-label', t('cell.aria', { row: E.ROW[i] + 1, col: E.COL[i] + 1, state }));
    }

    for (let d = 1; d <= 9; d++) {
      const left = 9 - counts[d];
      keys[d - 1].el.classList.toggle('done', left <= 0);
      keys[d - 1].count.textContent = left > 0 ? left : '';
      keys[d - 1].el.setAttribute('aria-label', t(notesMode ? 'key.note' : 'key.write', d));
    }
    pad.classList.toggle('pencil', notesMode);

    $('#notes').setAttribute('aria-pressed', String(notesMode));
    $('#undo').disabled = !game.history.length || game.done;
    $('#errors-stat').hidden = !settings.showErrors;
    $('#errors').textContent = limitOn() ? `${game.errors}/${MAX_ERRORS}` : game.errors;
    $('#errors').classList.toggle('bad', game.errors > 0);
    $('#hints').textContent = `${game.hints}/${MAX_HINTS}`;
    $('#hint').disabled = game.done || game.hints >= MAX_HINTS;
    $('#level-name').textContent = levelName(game.level);
    $('#timer').hidden = !settings.showTimer;
    $('#paused').hidden = !paused;
    board.classList.toggle('is-paused', paused);
    $('#pause').setAttribute('aria-label', t(paused ? 'resumePlay' : 'pause'));
    renderTimer();
  }

  function renderTimer() {
    if (game) $('#timer').textContent = formatTime(game.elapsed);
  }

  function renderHome() {
    const resume = $('#resume');
    resume.hidden = !game || game.done;
    if (!resume.hidden) {
      $('#resume-level').textContent = levelName(game.level);
      $('#resume-time').textContent = formatTime(game.elapsed);
    }
    const list = $('#level-list');
    list.innerHTML = '';
    for (const [id, pips] of Object.entries(LEVELS)) {
      const s = stats[id];
      const name = levelName(id), desc = t(`level.${id}.desc`);
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'level';
      btn.dataset.level = id;
      const marks = Array.from({ length: 6 }, (_, k) => `<i class="${k < pips ? 'on' : ''}"></i>`).join('');
      btn.innerHTML = `
        <span class="level-name-row"><span class="level-title">${name}</span>
          <span class="pips" aria-hidden="true">${marks}</span></span>
        <span class="level-best tnum">${s && s.record ? t('level.record', formatTime(s.record)) : ''}</span>
        <span class="level-desc">${desc}</span>`;
      btn.setAttribute('aria-label', t('level.aria', { name, pips, desc, record: s && s.record ? spokenTime(s.record) : '' }));
      li.appendChild(btn);
      list.appendChild(li);
    }
    const retry = toRetry().length;
    const count = $('#history-count');
    count.textContent = retry
      ? t('home.toRetry', retry)
      : past.length ? t('home.games', past.length) : '';
    count.classList.toggle('due', retry > 0);
    $('#home-foot').hidden = past.length > 0;
    photos.renderCount();
  }

  /* ---------- Historique ---------- */

  let historyFilter = 'retry';

  function renderHistory() {
    const body = $('#records-body');
    body.innerHTML = '';
    for (const id of Object.keys(LEVELS)) {
      const s = stats[id] || { won: 0 };
      const played = s.played ?? s.won;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${levelName(id)}</td><td class="tnum">${t('history.wonOf', { won: s.won, played })}</td>
        <td class="tnum">${s.record ? formatTime(s.record) : '—'}</td>`;
      body.appendChild(tr);
    }

    const retry = toRetry();
    $('#filter-retry-count').textContent = retry.length;
    for (const radio of document.querySelectorAll('input[name="history-filter"]')) radio.checked = radio.value === historyFilter;
    const wonGrids = new Set(past.filter(h => h.result === 'won').map(h => h.puzzle));
    const items = historyFilter === 'retry' ? retry : past;
    const list = $('#past-list');
    list.innerHTML = '';
    for (const h of items) {
      const li = document.createElement('li');
      li.className = 'past';
      const again = !wonGrids.has(h.puzzle);
      li.innerHTML = `
        <div class="past-main">
          <span class="past-title"><b>${levelName(h.level)}</b>
            <span class="tag ${h.result}">${t('result.' + h.result)}</span></span>
          <span class="past-meta"><span>${dateFormat.format(h.date)}</span>
            <span class="tnum">${formatTime(h.time)}</span>
            <span>${t('history.errors', h.errors)}</span>
            ${h.hints ? `<span>${t('history.withHint')}</span>` : ''}</span>
        </div>
        <button class="btn small${again ? '' : ' ghost'}" data-replay="${h.id}">${t(again ? 'history.retry' : 'history.replay')}</button>`;
      list.appendChild(li);
    }
    const empty = $('#past-empty');
    empty.hidden = items.length > 0;
    empty.textContent = historyFilter === 'retry'
      ? t('history.emptyRetry')
      : t('history.emptyAll');
  }

  async function replay(id) {
    const h = past.find(x => x.id === id);
    if (!h) return;
    if (wouldLose()) {
      const ok = await ask(
        t('ask.replay', { current: levelName(game.level), time: formatTime(game.elapsed) }),
        t('ask.replay.ok')
      );
      if (!ok) return;
    }
    newGame(h.level, { puzzle: toCells(h.puzzle), solution: toCells(h.solution) }, h.level === 'photo' ? photos.link(h.puzzle) : {});
  }

  /* ---------- Écrans et navigation ---------- */

  // L'historique du navigateur reste à deux niveaux : accueil, puis partie ou historique.
  // Le bouton retour (y compris celui d'Android) ramène donc toujours à l'accueil.
  const HASH = { game: '#jeu', history: '#historique', photos: '#photos', review: '#verifier' };
  const stateName = () => (history.state && history.state.s) || 'home';

  function showScreen(name, push = true) {
    if (name === 'game' && !game) name = 'home';
    hideHintPanel();
    if (screen === 'game' && name !== 'game') { tick(); save(); }
    screen = name;
    for (const s of ['home', 'game', 'history', 'photos', 'review']) $('#' + s).hidden = s !== name;
    if (push && name !== 'home' && stateName() !== name) {
      if (stateName() === 'home') history.pushState({ s: name }, '', HASH[name]);
      else history.replaceState({ s: name }, '', HASH[name]);
    }
    if (name === 'game') lastTick = performance.now();
    if (name === 'home') renderHome();
    if (name === 'history') renderHistory();
    if (name === 'photos') photos.render();
    window.scrollTo(0, 0);
  }

  history.replaceState({ s: 'home' }, '', location.pathname + location.search);
  window.addEventListener('popstate', () => {
    const open = document.querySelector('dialog[open]');
    if (open) {
      open.close();
      if (screen !== 'home') history.pushState({ s: screen }, '', HASH[screen]);
      return;
    }
    showScreen(stateName(), false);
  });

  function goHome() {
    if (stateName() !== 'home') history.back();
    else showScreen('home');
  }

  /* ---------- Chronomètre ---------- */

  const running = () => screen === 'game' && game && !game.done && !paused && document.visibilityState === 'visible';

  function tick() {
    const now = performance.now();
    if (running()) game.elapsed += now - lastTick;
    lastTick = now;
    if (screen === 'game') renderTimer();
    if (running() && now - lastSave > 5000) save();
  }
  setInterval(tick, 500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      tick();
      if (screen === 'game' && game && !game.done) { paused = true; render(); }
      save();
    } else {
      lastTick = performance.now();
    }
  });
  window.addEventListener('pagehide', () => { tick(); save(); });

  function setPaused(value) {
    if (!game || game.done) return;
    tick();
    paused = value;
    lastTick = performance.now();
    render();
  }

  /* ---------- Événements ---------- */

  board.addEventListener('click', e => {
    const el = e.target.closest('.cell');
    if (!el || !game || paused) return;
    const i = Number(el.dataset.i);
    selected = i;
    render();
  });

  pad.addEventListener('click', e => {
    const k = e.target.closest('.key');
    if (k) input(Number(k.dataset.d));
  });

  $('#undo').addEventListener('click', () => { hideHintPanel(); undo(); });
  $('#hint-close').addEventListener('click', hideHintPanel);
  $('#erase').addEventListener('click', erase);
  $('#hint').addEventListener('click', askHint);
  $('#notes').addEventListener('click', () => { notesMode = !notesMode; render(); });
  $('#pause').addEventListener('click', () => setPaused(!paused));
  $('#resume-play').addEventListener('click', () => setPaused(false));
  $('#back').addEventListener('click', goHome);
  $('#history-back').addEventListener('click', goHome);
  $('#open-history').addEventListener('click', () => {
    historyFilter = toRetry().length ? 'retry' : 'all';
    showScreen('history');
  });
  $('#history').addEventListener('change', e => {
    if (e.target.name === 'history-filter') { historyFilter = e.target.value; renderHistory(); }
  });
  $('#past-list').addEventListener('click', e => {
    const btn = e.target.closest('[data-replay]');
    if (btn) replay(btn.dataset.replay);
  });
  $('#resume').addEventListener('click', openGame);
  $('#more').addEventListener('click', () => {
    $('#menu-new').hidden = !!game && game.level === 'photo'; $('#more-sheet').returnValue = ''; $('#more-sheet').showModal(); });

  $('#level-list').addEventListener('click', async e => {
    const btn = e.target.closest('.level');
    if (!btn) return;
    const level = btn.dataset.level;
    if (wouldLose()) {
      const ok = await ask(
        t('ask.newLevel', { level: levelName(level), current: levelName(game.level), time: formatTime(game.elapsed) }),
        t('newPuzzle')
      );
      if (!ok) return;
    }
    startLevel(level);
  });

  $('#more-sheet').addEventListener('close', async () => {
    const action = $('#more-sheet').returnValue;
    if (!game) return;
    if (action === 'fill' && !game.done) fillNotes();
    if (action === 'clear' && !game.done) clearNotes();
    if (action === 'settings') openSettings();
    if (action === 'restart' && await ask(t('ask.restart'), t('ask.restart.ok'))) restart();
    if (action === 'new' && await ask(t('ask.new', { level: levelName(game.level) }), t('newPuzzle'))) startLevel(game.level);
  });

  $('#lost').addEventListener('close', () => {
    const action = $('#lost').returnValue;
    if (action === 'retry') newGame(game.level, { puzzle: game.puzzle, solution: game.solution }, game.scan ? { scan: game.scan } : {});
    else if (action === 'menu') goHome();
  });

  $('#win').addEventListener('close', () => {
    const action = $('#win').returnValue;
    if (action === 'again' && game.level === 'photo') showScreen('photos');
    else if (action === 'again') startLevel(game.level);
    else if (action === 'menu') goHome();
  });

  // Toucher le fond assombri ferme la feuille ou la carte.
  for (const dlg of document.querySelectorAll('dialog')) {
    dlg.addEventListener('click', e => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) dlg.close();
    });
  }

  // Réglages
  function openSettings() {
    for (const input of document.querySelectorAll('[data-setting]')) input.checked = !!settings[input.dataset.setting];
    for (const radio of document.querySelectorAll('input[name="theme"]')) radio.checked = radio.value === settings.theme;
    for (const radio of document.querySelectorAll('input[name="lang"]')) radio.checked = radio.value === lang();
    $('[data-setting="errorLimit"]').disabled = !settings.showErrors;
    $('#settings').showModal();
  }
  $('#open-settings').addEventListener('click', openSettings);
  $('#settings').addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.setting) settings[el.dataset.setting] = el.checked;
    $('[data-setting="errorLimit"]').disabled = !settings.showErrors;
    document.documentElement.classList.toggle('hand-digits', settings.handDigits);
    if (el.name === 'theme') { settings.theme = el.value; applyTheme(); }
    if (el.name === 'lang') { settings.lang = el.value; applyLanguage(); if (hintShown) showHintPanel(hintShown); }
    store.set(KEYS.settings, settings);
    render();
    if (screen === 'home') renderHome();
    if (screen === 'history') renderHistory();
    if (screen === 'photos') photos.render();
  });

  // Clavier (ordinateur, tablette avec clavier)
  document.addEventListener('keydown', e => {
    if (screen !== 'game' || !game || document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      return;
    }
    const k = e.key;
    if (/^[1-9]$/.test(k)) { input(Number(k)); e.preventDefault(); return; }
    if (k === 'Backspace' || k === 'Delete' || k === '0') { erase(); e.preventDefault(); return; }
    if (k === 'n' || k === 'N') { notesMode = !notesMode; render(); return; }
    if (k === 'Escape') { if (hintShown) hideHintPanel(); else { selected = -1; render(); } return; }
    const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
    if (k in moves && !paused) {
      e.preventDefault();
      if (selected < 0) selected = 40;
      else {
        const r = E.ROW[selected], c = E.COL[selected];
        if (k === 'ArrowUp') selected = ((r + 8) % 9) * 9 + c;
        if (k === 'ArrowDown') selected = ((r + 1) % 9) * 9 + c;
        if (k === 'ArrowLeft') selected = r * 9 + (c + 8) % 9;
        if (k === 'ArrowRight') selected = r * 9 + (c + 1) % 9;
      }
      cells[selected].el.focus({ preventScroll: true });
      render();
    }
  });

  /* ---------- Démarrage ---------- */

  // js/photos.js uses these, and answers with what the game needs from the photographed puzzles.
  const photos = window.SudokuPhotos({
    $, E, t, ask, toast, store, settings, toCells, wouldLose, newGame, showScreen, goHome,
    current: () => game,
    forget: () => { game = null; save(); },
    levelName, formatTime, dateFormat: () => dateFormat,
  });

  applyLanguage();
  applyTheme();
  document.documentElement.classList.toggle('hand-digits', settings.handDigits);
  showScreen('home', false);
  setTimeout(refillPool, 1500);

  if ('serviceWorker' in navigator && !native && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
