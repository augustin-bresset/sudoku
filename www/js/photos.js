// Photographed puzzles: taking the picture, checking what was read, and the list kept on the device.
window.SudokuPhotos = app => {
  'use strict';

  const { $, E, t, ask, toast, store, settings, toCells } = app;
  const KEY = 'sudoku.scans.v1';
  const PHOTO_MAX = 1800; // the photo is reduced to this size before it is read
  const zeros = () => new Array(81).fill(0);

  // { id, date, puzzle, solution, thumb, done, state: { values, notes, hinted, errors, hints, elapsed } }
  let scans = store.get(KEY, []);
  let review = null; // the grid being checked: { givens, written, doubt, side, picture, shown, before }
  let selected = -1;

  /* ---------- List ---------- */

  const find = id => scans.find(s => s.id === id);
  const freshState = values => ({ values, notes: zeros(), hinted: new Array(81).fill(false), errors: 0, hints: 0, elapsed: 0 });

  // Called at each save of the game: keeps the progress of the photographed puzzle being played.
  function sync(game) {
    const scan = find(game.scan);
    if (!scan) return;
    if (game.done) {
      scan.done = scan.done || !game.lost;
      scan.state = freshState(toCells(scan.puzzle));
    } else {
      scan.done = false;
      const { values, notes, hinted, errors, hints, elapsed } = game;
      scan.state = { values, notes, hinted, errors, hints, elapsed };
    }
    store.set(KEY, scans);
  }

  // A game replayed from the history goes on updating its saved puzzle, if it still exists.
  function link(puzzle) {
    const scan = scans.find(s => s.puzzle === puzzle);
    return scan ? { scan: scan.id } : {};
  }

  function renderCount() {
    $('#photos-count').textContent = scans.length ? t('photos.count', scans.length) : '';
  }

  function render() {
    const list = $('#scan-list');
    list.innerHTML = '';
    for (const s of scans) {
      const left = s.state.values.filter(v => !v).length;
      const started = s.state.values.join('') !== s.puzzle;
      const li = document.createElement('li');
      li.className = 'past';
      li.innerHTML = `
        <img class="scan-thumb" alt="">
        <div class="past-main">
          <span class="past-title"><b>${app.dateFormat().format(s.date)}</b>
            ${s.done ? `<span class="tag won">${t('result.won')}</span>` : ''}</span>
          <span class="past-meta">${s.done ? '' : `<span>${t('photos.left', left)}</span>`}
            ${s.state.elapsed ? `<span class="tnum">${app.formatTime(s.state.elapsed)}</span>` : ''}</span>
        </div>
        <button class="icon-btn" data-delete="${s.id}" aria-label="${t('photos.delete')}"><svg><use href="#i-trash"/></svg></button>
        <button class="btn small${s.done ? ' ghost' : ''}" data-play="${s.id}">${t(s.done ? 'history.replay' : started ? 'photos.continue' : 'photos.play')}</button>`;
      const img = li.querySelector('img');
      if (s.thumb) img.src = s.thumb; else img.remove();
      list.appendChild(li);
    }
    $('#scan-empty').hidden = scans.length > 0;
  }

  async function play(id) {
    const s = find(id);
    if (!s) return;
    const now = app.current();
    if (s.done && !(await ask(t('photos.replay.ask'), t('ask.replay.ok')))) return;
    if (app.wouldLose()) {
      const ok = await ask(t('ask.replay', { current: app.levelName(now.level), time: app.formatTime(now.elapsed) }), t('ask.replay.ok'));
      if (!ok) return;
    }
    const state = s.done ? freshState(toCells(s.puzzle)) : JSON.parse(JSON.stringify(s.state));
    app.newGame('photo', { puzzle: toCells(s.puzzle), solution: toCells(s.solution) }, { ...state, scan: s.id });
  }

  async function remove(id) {
    if (!(await ask(t('photos.delete.ask'), t('photos.delete.ok')))) return;
    scans = scans.filter(s => s.id !== id);
    store.set(KEY, scans);
    const now = app.current();
    if (now && now.scan === id) app.forget();
    render();
  }

  $('#scan-list').addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.play) play(btn.dataset.play);
    if (btn.dataset.delete) remove(btn.dataset.delete);
  });
  $('#open-photos').addEventListener('click', () => app.showScreen('photos'));
  $('#photos-back').addEventListener('click', app.goHome);

  /* ---------- Reading a photo ---------- */

  function pixelsOf(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * k);
        canvas.height = Math.round(img.naturalHeight * k);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height); // follows the orientation noted by the camera
        URL.revokeObjectURL(url);
        resolve(ctx.getImageData(0, 0, canvas.width, canvas.height));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable image')); };
      img.src = url;
    });
  }

  function readInWorker({ data, width, height }) {
    return new Promise((resolve, reject) => {
      const worker = new Worker('js/scan-worker.js');
      worker.onmessage = e => { worker.terminate(); resolve(e.data); };
      worker.onerror = e => { worker.terminate(); reject(new Error(e.message)); };
      worker.postMessage({ pixels: data.buffer, w: width, h: height }, [data.buffer]);
    });
  }

  async function open(file) {
    if (!file) return;
    $('#loading-text').textContent = t('photos.reading');
    $('#loading').hidden = false;
    try {
      const pixels = await pixelsOf(file).catch(() => null);
      if (!pixels) { toast(t('photos.noImage')); return; }
      const got = await readInWorker(pixels);
      if (!got) { toast(t('photos.noGrid'), 4500); return; }
      startReview(got);
    } catch (err) {
      console.error(err);
      toast(t('photos.noGrid'), 4500);
    } finally {
      $('#loading').hidden = true;
      $('#loading-text').textContent = t('loading');
    }
  }
  for (const id of ['#photo-camera', '#photo-file']) {
    $(id).addEventListener('change', e => {
      const file = e.target.files[0];
      open(file).finally(() => { e.target.value = ''; });
    });
  }

  /* ---------- Checking what was read ---------- */

  const board = $('#review-board'), cells = [];
  for (let i = 0; i < 81; i++) {
    const el = document.createElement('button');
    const r = E.ROW[i], c = E.COL[i];
    el.className = 'cell';
    if (c === 2 || c === 5) el.classList.add('c-box');
    if (c === 8) el.classList.add('c-edge');
    if (r === 2 || r === 5) el.classList.add('r-box');
    if (r === 8) el.classList.add('r-edge');
    el.dataset.i = i;
    el.innerHTML = '<span class="val"></span>';
    board.appendChild(el);
    cells.push({ el, val: el.firstChild });
  }
  const pad = $('#review-pad');
  for (let d = 1; d <= 9; d++) {
    const k = document.createElement('button');
    k.className = 'key';
    k.dataset.d = d;
    k.innerHTML = `<span class="key-d">${d}</span>`;
    pad.appendChild(k);
  }

  function startReview(got) {
    review = got;
    selected = review.doubt.indexOf(true);
    const canvas = $('#review-photo');
    canvas.width = canvas.height = got.side;
    canvas.getContext('2d').putImageData(new ImageData(got.picture, got.side, got.side), 0, 0);
    app.showScreen('review');
    renderReview();
  }

  // What the printed digits are worth as a puzzle: { solutions, clash: cells that break the rules, solution,
  // blame: the digits to remove, or the suspects, when there is no solution,
  // mistakes: written digits that the solution rejects, misread: printed digits that would explain all of them }
  function judge() {
    const { givens, written } = review, verdict = weigh(givens), { solution } = verdict;
    verdict.mistakes = solution ? [...written.keys()].filter(i => written[i] && written[i] !== solution[i]) : [];
    verdict.misread = verdict.mistakes.length > 1 ? E.misread(givens, written) : [];
    verdict.blame = verdict.solutions ? null : E.culprits(givens, written);
    return verdict;
  }

  function weigh(givens) {
    const clash = new Set();
    givens.forEach((d, i) => { if (d) for (const p of E.PEERS[i]) if (givens[p] === d) clash.add(i); });
    if (clash.size) return { solutions: 0, clash };
    if (givens.filter(Boolean).length < 17) return { solutions: 2, clash }; // 17 is the proven minimum
    const solutions = E.countSolutions(givens, 2);
    return { solutions, clash, solution: solutions === 1 ? E.solve(givens) : null };
  }

  function renderReview() {
    const { givens, written, doubt } = review;
    const key = givens.join('') + written.join('');
    if (review.key !== key) { review.verdict = judge(); review.key = key; } // selecting a cell changes nothing
    const { verdict } = review, { blame, solution, mistakes } = verdict;
    const shown = settings.showErrors || review.shown;
    // Digits known to be wrong, and those among which the wrong one hides.
    const wrong = new Set(blame ? (blame.sure ? blame.cells : []) : shown ? mistakes : []);
    const suspect = new Set(blame ? (blame.sure ? [] : blame.cells.length ? blame.cells : verdict.clash) : shown ? verdict.misread : []);
    review.wrong = [...wrong];
    cells.forEach(({ el, val }, i) => {
      const d = givens[i] || written[i];
      val.textContent = d || '';
      el.classList.toggle('given', givens[i] > 0);
      el.classList.toggle('user', written[i] > 0);
      el.classList.toggle('wrong', wrong.has(i));
      el.classList.toggle('suspect', suspect.has(i));
      el.classList.toggle('doubt', doubt[i]);
      el.classList.toggle('sel', i === selected);
      const state = d ? `${d}, ${t(givens[i] ? 'review.given' : 'review.written')}` : t('cell.empty');
      el.setAttribute('aria-label', t('cell.aria', { row: E.ROW[i] + 1, col: E.COL[i] + 1, state: state + (wrong.has(i) ? ', ' + t('review.toRemove') : suspect.has(i) ? ', ' + t('review.suspect') : '') + (doubt[i] ? ', ' + t('review.doubt') : '') }));
    });
    for (const k of pad.children) k.setAttribute('aria-label', t('key.write', k.dataset.d));

    const doubts = doubt.filter(Boolean).length;
    let text;
    if (blame && blame.sure) text = t('review.blame', wrong.size);
    else if (blame && blame.cells.length) text = t('review.suspects', { count: blame.count, among: blame.cells.length });
    else if (verdict.clash.size) text = t('review.clash');
    else if (verdict.solutions === 0) text = t('review.none');
    else if (verdict.solutions > 1) text = t('review.many');
    else text = (suspect.size ? '' : t('review.ok')) + (wrong.size ? t('review.wrong', wrong.size) : '') + (suspect.size ? t('review.misread', suspect.size) : '') + (doubts ? t('review.check', doubts) : '');
    $('#review-status').textContent = text.trim();
    $('#review-status').classList.toggle('bad', verdict.solutions !== 1);
    // One button, for what can be done now: remove the wrong digits, put them back, or look for them.
    const fix = $('#review-fix');
    fix.dataset.do = wrong.size ? 'remove' : review.before ? 'restore' : 'search';
    fix.hidden = !wrong.size && !review.before && !(solution && !shown && written.some(Boolean));
    fix.textContent = t(`review.fix.${fix.dataset.do}`, wrong.size);
    $('#review-save').disabled = verdict.solutions !== 1;
    $('#review-erase').disabled = selected < 0;
    if (selected >= 0 && (givens[selected] || written[selected])) {
      for (const r of document.querySelectorAll('input[name="review-kind"]')) r.checked = r.value === (givens[selected] ? 'given' : 'written');
    }
    // The same cell on the photo.
    const mark = $('#review-mark');
    mark.hidden = selected < 0;
    if (selected >= 0) {
      mark.style.left = `${E.COL[selected] * 100 / 9}%`;
      mark.style.top = `${E.ROW[selected] * 100 / 9}%`;
    }
  }

  const kind = () => document.querySelector('input[name="review-kind"]:checked').value;
  function setCell(d) {
    if (selected < 0) { toast(t('toast.selectCell')); return; }
    review.givens[selected] = kind() === 'given' ? d : 0;
    review.written[selected] = kind() === 'written' ? d : 0;
    review.doubt[selected] = false;
    review.before = null;
    renderReview();
  }

  $('#review-fix').addEventListener('click', e => {
    const what = e.currentTarget.dataset.do;
    if (what === 'remove') {
      const { givens, written, doubt, wrong } = review;
      review.before = { givens: givens.slice(), written: written.slice(), doubt: doubt.slice() };
      for (const i of wrong) { givens[i] = written[i] = 0; doubt[i] = false; }
    } else if (what === 'restore') {
      Object.assign(review, review.before, { before: null });
    } else {
      review.shown = true;
      if (!review.verdict.mistakes.length) toast(t('review.noMistake'));
    }
    renderReview();
  });

  board.addEventListener('click', e => {
    const el = e.target.closest('.cell');
    if (!el || !review) return;
    // Leaving a striped cell after a look at it settles it.
    if (selected >= 0 && selected !== Number(el.dataset.i)) review.doubt[selected] = false;
    selected = Number(el.dataset.i);
    renderReview();
  });
  pad.addEventListener('click', e => { const k = e.target.closest('.key'); if (k && review) setCell(Number(k.dataset.d)); });
  $('#review-erase').addEventListener('click', () => setCell(0));
  $('#review').addEventListener('change', e => {
    if (e.target.name !== 'review-kind' || selected < 0) return;
    const d = review.givens[selected] || review.written[selected];
    if (d) setCell(d);
  });
  document.addEventListener('keydown', e => {
    if ($('#review').hidden || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey) return;
    if (/^[1-9]$/.test(e.key)) setCell(Number(e.key));
    else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') setCell(0);
    else return;
    e.preventDefault();
  });

  function close() {
    review = null;
    selected = -1;
    app.showScreen('photos');
  }
  $('#review-back').addEventListener('click', async () => {
    if (await ask(t('review.discard.ask'), t('review.discard.ok'))) close();
  });

  $('#review-save').addEventListener('click', () => {
    const { givens, written, verdict } = review;
    if (!verdict.solution) return;
    const small = document.createElement('canvas');
    small.width = small.height = 160;
    small.getContext('2d').drawImage($('#review-photo'), 0, 0, 160, 160);
    const puzzle = givens.join('');
    const known = scans.find(s => s.puzzle === puzzle);
    const values = givens.map((d, i) => d || written[i]);
    const done = values.join('') === verdict.solution.join('');
    const scan = {
      id: known ? known.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: Date.now(), puzzle, solution: verdict.solution.join(''),
      thumb: small.toDataURL('image/jpeg', 0.7), done, state: freshState(values),
    };
    const next = [scan, ...scans.filter(s => s !== known)];
    if (!store.set(KEY, next)) { toast(t('photos.full'), 4500); return; }
    scans = next;
    // The paper is now ahead of the game that was open on this puzzle.
    const now = app.current();
    if (known && now && now.scan === known.id) app.forget();
    close();
    toast(t(done ? 'photos.doneToast' : known ? 'photos.known' : 'photos.savedToast'), done ? 4500 : 2200);
  });

  return { sync, link, render, renderCount };
};
