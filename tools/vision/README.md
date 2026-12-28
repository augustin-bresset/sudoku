# Reading digits from photos

`www/js/vision.js` finds the grid and cuts the cells. A small convolutional network, whose weights are in
`www/js/digits.js`, recognises the digits. This folder trains and measures it. Nothing here ships with the app.

| File | Role |
| --- | --- |
| `synth.py` | draws synthetic grids: printed fonts, handwriting, notes, stains, blur, shadows |
| `extract.js` | cuts their cells with the app's own code |
| `real.js` | cuts the cells of real, labelled photos |
| `train.py` | trains the network and writes `www/js/digits.js` |
| `evaluate.js` | measures the whole chain on real photos |

## Data

- [Sudoku Dataset](https://github.com/wichtounet/sudoku_dataset), Baptiste Wicht and Jean Hennebert, CC BY 4.0.
  160 photos train the network; the other 40, and the five labelled photos with natural handwriting, only measure it.
- MNIST, and the handwriting fonts of [Google Fonts](https://github.com/google/fonts) (`ofl/`, `apache/`).
- The printed fonts installed on the computer.

## Results (28 December 2026)

Whole grids read with no wrong digit, on photos never used for training, after the check against the rules:

| Photos | Exact grids |
| --- | --- |
| printed puzzles | 40 of 40 |
| the same, with handwritten digits added by computer | 37 of 40 |
| filled by hand on paper | 4 of 5 (one wrong digit in the fifth) |

## Steps

```bash
python3 synth.py SYN 330 SEED MNIST_RAW GOOGLE_FONTS && node extract.js SYN/SEED   # for 16 seeds, in parallel
node real.js DATASET RAW LIST REAL/train_print                                     # see real.js for the inputs
python3 train.py SYN REAL ../../www/js/digits.js 6
node evaluate.js DATASET RAW LIST
```
