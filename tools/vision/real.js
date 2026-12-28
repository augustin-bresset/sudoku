// Cuts the cells of real photos to complete the training set. Usage: node real.js DATASET RAW_DIR LIST OUT
// DATASET: clone of github.com/wichtounet/sudoku_dataset (CC BY 4.0). RAW_DIR holds each photo as
// <folder>__<name>.raw: width and height (uint32), then RGBA bytes. LIST: file with one "folder/name.jpg" per line.
'use strict';
const fs = require('fs');
require('../../www/js/vision.js');
const V = globalThis.SudokuVision;

const [, , dataset, raws, list, out] = process.argv;
const labelsOf = path => fs.readFileSync(path, 'latin1').trim().split(/\r?\n/).slice(2).join(' ').trim().split(/\s+/).map(Number);
const patches = [], aux = [], y = [];
let used = 0, skipped = 0;
for (const line of fs.readFileSync(list, 'utf8').trim().split(/\s+/)) {
  const [folder, file] = line.split('/').slice(-2), name = file.replace('.jpg', '');
  const raw = `${raws}/${folder}__${name}.raw`;
  if (!fs.existsSync(raw)) continue;
  const labels = labelsOf(`${dataset}/${folder}/${name}.dat`);
  const printed = folder === 'mixed' && fs.existsSync(`${dataset}/images/${name}.dat`) ? labelsOf(`${dataset}/images/${name}.dat`) : labels;
  const b = fs.readFileSync(raw);
  const pic = V.reduce(b.subarray(8), b.readUInt32LE(0), b.readUInt32LE(4), V.WORK);
  const found = V.locate(pic);
  const cells = found && V.cut(V.straighten(pic, found.crossings));
  // A photo whose layout disagrees with its labels (turned, or badly straightened) would teach wrong answers.
  if (!cells || cells.filter((c, i) => labels[i] && !c).length > 2 || cells.filter((c, i) => c && !labels[i]).length > 20) { skipped++; continue; }
  used++;
  cells.forEach((c, i) => {
    if (!c) return;
    patches.push(Buffer.from(Uint8Array.from(c.patch, v => Math.round(v * 255))));
    aux.push(...c.aux);
    y.push(labels[i] ? labels[i] + (printed[i] ? 0 : 10) : 0);
  });
}
fs.writeFileSync(out + '.patch', Buffer.concat(patches));
fs.writeFileSync(out + '.aux', Buffer.from(Float32Array.from(aux).buffer));
fs.writeFileSync(out + '.y', Buffer.from(y));
console.log(`${out}: ${used} photos, ${skipped} left out, ${y.length} pictures`);
