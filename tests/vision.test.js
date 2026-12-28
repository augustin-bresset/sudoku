// Reads a real photo of a started puzzle, upright and turned: digits, printed or handwritten, and the solution.
// Accuracy over many photos is measured by tools/vision/evaluate.js.
'use strict';
const assert = require('node:assert');
const fs = require('fs');
const zlib = require('zlib');
for (const f of ['engine', 'digits', 'vision']) require(`../www/js/${f}.js`);
const V = globalThis.SudokuVision, E = globalThis.SudokuEngine;

const file = zlib.gunzipSync(fs.readFileSync(`${__dirname}/fixtures/started-puzzle.gray.gz`));
const w = file.readUInt32LE(0), h = file.readUInt32LE(4), gray = file.subarray(8);
const GIVENS = '900000004083607920050000070000328000200060003000475000010000060032709140700000009';
const WRITTEN = '027000600000000000006000000000000000000000000300000000009000000600000000000006000';
const net = V.loadNet(globalThis.SUDOKU_DIGITS);

function rgba(at, W, H) {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.fill(gray[at(x, y)], (y * W + x) * 4, (y * W + x) * 4 + 3);
  return [out, W, H];
}
const views = {
  upright: rgba((x, y) => y * w + x, w, h),
  'quarter turn': rgba((x, y) => (h - 1 - x) * w + y, h, w),
  'upside down': rgba((x, y) => (h - 1 - y) * w + w - 1 - x, w, h),
};
for (const [name, picture] of Object.entries(views)) {
  const got = V.read(...picture, net);
  assert.ok(got, `${name}: grid found`);
  const { givens, written, solutions } = V.settle(got.cells, E);
  assert.equal(givens.join(''), GIVENS, `${name}: printed digits`);
  assert.equal(written.join(''), WRITTEN, `${name}: handwritten digits`);
  assert.equal(solutions, 1);
  console.log(`ok   ${name}`);
}

// A clearly written mistake must stay: only hesitant readings are corrected with the solution.
const solution = E.solve([...GIVENS].map(Number));
const sure = (digit, hand) => ({ digit, hand, sure: 0.99, sureHand: 1, p: Array.from({ length: 10 }, (_, d) => (d === digit ? 0.99 : 0.001)) });
const cells = [...GIVENS].map((c, i) => (+c ? sure(+c, false) : { digit: 0, hand: false, sure: 1, sureHand: 1, p: null }));
const hole = GIVENS.indexOf('0'), mistake = solution[hole] % 9 + 1;
cells[hole] = sure(mistake, true);
assert.equal(V.settle(cells, E).written[hole], mistake, 'a clear mistake is kept');

// 2026-12-28: a handwritten 5 taken for a stain left an empty cell with nothing to warn the player.
const stain = { digit: 0, hand: false, sure: 0.98, sureHand: 1, p: [0.98, ...new Array(9).fill(0.002)] };
const stained = cells.slice();
stained[hole] = stain;
assert.equal(V.settle(stained, E).doubt[hole], true, 'a mark left out must be shown for checking');
assert.equal(V.settle(stained, E).doubt.filter(Boolean).length, 1, 'only that cell is doubtful');

// A photo without any grid is refused.
assert.equal(V.read(new Uint8ClampedArray(400 * 400 * 4).fill(200), 400, 400, net), null);
console.log('ok   mistakes kept, photo without a grid refused');
