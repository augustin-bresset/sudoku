// Cuts the cells of synthetic grids with the app's own code. Usage: node extract.js FILE_WITHOUT_EXTENSION
// Writes .patch (28 x 28 bytes per cell), .aux (6 floats) and .y (label), leaving out the cells seen as empty.
'use strict';
const fs = require('fs');
require('../../www/js/vision.js');
const V = globalThis.SudokuVision;

const base = process.argv[2], N = V.SIDE * V.SIDE;
const grids = fs.readFileSync(base + '.gray'), labels = fs.readFileSync(base + '.lab');
const patches = [], aux = [], y = [];
let missed = 0, digits = 0;
for (let g = 0; g < labels.length / 81; g++) {
  const gray = Float32Array.from(grids.subarray(g * N, (g + 1) * N));
  const none = new Float32Array(N);
  V.cut({ w: V.SIDE, h: V.SIDE, gray, blue: none, red: none }).forEach((cell, i) => {
    const label = labels[g * 81 + i];
    if (label) digits++;
    if (!cell) { if (label) missed++; return; }
    patches.push(Buffer.from(Uint8Array.from(cell.patch, v => Math.round(v * 255))));
    aux.push(...cell.aux);
    y.push(label);
  });
}
fs.writeFileSync(base + '.patch', Buffer.concat(patches));
fs.writeFileSync(base + '.aux', Buffer.from(Float32Array.from(aux).buffer));
fs.writeFileSync(base + '.y', Buffer.from(y));
console.log(`${base}: ${y.length} pictures, ${missed} of ${digits} digits missed`);
