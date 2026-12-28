// Reads the photo away from the main thread, so that the screen never freezes. The photo stays on the device.
importScripts('engine.js', 'digits.js', 'vision.js');

self.onmessage = e => {
  const { pixels, w, h } = e.data;
  const V = self.SudokuVision;
  const got = V.read(new Uint8ClampedArray(pixels), w, h, V.loadNet(self.SUDOKU_DIGITS));
  if (!got) { self.postMessage(null); return; }
  const { flat } = got, picture = new Uint8ClampedArray(V.SIDE * V.SIDE * 4);
  for (let p = 0; p < V.SIDE * V.SIDE; p++) {
    const r = flat.red[p] + flat.gray[p], b = flat.blue[p] + flat.gray[p];
    picture.set([r, (flat.gray[p] - 0.299 * r - 0.114 * b) / 0.587, b, 255], p * 4);
  }
  const { givens, written, solutions, doubt } = V.settle(got.cells, self.SudokuEngine);
  self.postMessage({ givens, written, solutions, doubt, picture, side: V.SIDE }, [picture.buffer]);
};
