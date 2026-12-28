// Measures the reading of real photos, from the raw picture to the checked puzzle.
// Usage: node evaluate.js DATASET RAW_DIR LIST [-v]   (same inputs as real.js; "mixed" photos also hold handwriting)
'use strict';
const fs = require('fs');
require('../../www/js/engine.js');
require('../../www/js/digits.js');
require('../../www/js/vision.js');
const V = globalThis.SudokuVision, E = globalThis.SudokuEngine;
const net = V.loadNet(globalThis.SUDOKU_DIGITS);

const [, , dataset, raws, list, verbose] = process.argv;
const labelsOf = path => fs.readFileSync(path, 'latin1').trim().split(/\r?\n/).slice(2).join(' ').trim().split(/\s+/).map(Number);
const sum = { photos: 0, noGrid: 0, digits: 0, wrong: 0, perfect: 0, perfectAfter: 0, kind: 0, solved: 0 };
let slowest = 0;
for (const line of fs.readFileSync(list, 'utf8').trim().split(/\s+/)) {
  const [folder, file] = line.split('/').slice(-2), name = file.replace('.jpg', '');
  const labels = labelsOf(`${dataset}/${folder}/${name}.dat`);
  const original = `${dataset}/images/${name}.dat`;
  const printed = folder === 'mixed' && fs.existsSync(original) ? labelsOf(original) : folder === 'images' ? labels : null;
  const b = fs.readFileSync(`${raws}/${folder}__${name}.raw`);
  const start = Date.now();
  const got = V.read(b.subarray(8), b.readUInt32LE(0), b.readUInt32LE(4), net);
  const fixed = got && V.settle(got.cells, E);
  slowest = Math.max(slowest, Date.now() - start);
  sum.photos++;
  if (!got) { sum.noGrid++; console.log(`${folder}/${name}: no grid`); continue; }
  const wrong = got.cells.map((c, i) => (c.digit !== labels[i] ? `${i}:${labels[i]}>${c.digit}` : '')).filter(Boolean);
  const after = labels.filter((d, i) => (fixed.givens[i] || fixed.written[i]) !== d).length;
  const kinds = printed ? got.cells.filter((c, i) => labels[i] && c.digit && c.hand === !!printed[i]).length : 0;
  sum.digits += labels.filter(Boolean).length;
  sum.wrong += wrong.length;
  sum.kind += kinds;
  if (!wrong.length) sum.perfect++;
  if (!after) sum.perfectAfter++;
  if (fixed.solutions === 1) sum.solved++;
  if (verbose || wrong.length || kinds) console.log(`${folder}/${name}: ${wrong.length} wrong [${wrong.slice(0, 8)}], ${after} after check, ${kinds} printed/handwritten mix-ups, ${fixed.solutions} solution(s), ${got.cells.filter(c => c.digit && !c.hand).length} printed`);
}
console.log(JSON.stringify(sum), `slowest ${slowest} ms`);
