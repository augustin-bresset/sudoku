/*
 * Reads a sudoku from a photo, on the device: finds the grid, straightens it, cuts out the 81 cells and
 * recognises each digit, printed or handwritten. No dependency; works in a page, in a Web Worker and in Node.
 * The digit classifier (js/digits.js) is trained by tools/vision/train.py.
 */
(function (root) {
  'use strict';

  const CELL = 48;          // side of a cell in the straightened grid, in pixels
  const SIDE = CELL * 9;
  const PATCH = 28;         // side of the picture given to the classifier
  const WORK = 1000;        // the photo is searched at this size at most

  /* ---------- Pictures ---------- */

  // Grey level and two colour differences, reduced to `max` pixels on the longest side by averaging.
  function reduce(rgba, w, h, max) {
    const k = Math.max(1, Math.max(w, h) / max);
    const W = Math.round(w / k), H = Math.round(h / k);
    const gray = new Float32Array(W * H), blue = new Float32Array(W * H), red = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const y0 = Math.floor(y * h / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / H));
      for (let x = 0; x < W; x++) {
        const x0 = Math.floor(x * w / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / W));
        let r = 0, g = 0, b = 0;
        for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) {
          const p = (v * w + u) * 4;
          r += rgba[p]; g += rgba[p + 1]; b += rgba[p + 2];
        }
        const n = (y1 - y0) * (x1 - x0), p = y * W + x;
        gray[p] = (0.299 * r + 0.587 * g + 0.114 * b) / n;
        blue[p] = b / n - gray[p];
        red[p] = r / n - gray[p];
      }
    }
    return { w: W, h: H, gray, blue, red };
  }

  // Mean over a square window of radius `r`, through a summed-area table.
  function boxMean(src, w, h, r) {
    const sum = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let line = 0;
      for (let x = 0; x < w; x++) {
        line += src[y * w + x];
        sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + line;
      }
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        out[y * w + x] = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) /
          ((y1 - y0) * (x1 - x0));
      }
    }
    return out;
  }

  // Connected groups of set pixels (8 neighbours). Returns each group's list of pixels.
  function groups(mask, w, h, minSize) {
    const seen = new Uint8Array(w * h);
    const out = [];
    const stack = [];
    for (let s = 0; s < w * h; s++) {
      if (!mask[s] || seen[s]) continue;
      const pixels = [];
      stack.push(s); seen[s] = 1;
      while (stack.length) {
        const p = stack.pop();
        pixels.push(p);
        const x = p % w, y = (p - x) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const u = x + dx, v = y + dy;
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const q = v * w + u;
          if (mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
        }
      }
      if (pixels.length >= minSize) out.push(pixels);
    }
    return out;
  }

  function sample(src, w, h, x, y) {
    x = Math.max(0, Math.min(w - 1.001, x)); y = Math.max(0, Math.min(h - 1.001, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, p = y0 * w + x0;
    return (src[p] * (1 - fx) + src[p + 1] * fx) * (1 - fy) + (src[p + w] * (1 - fx) + src[p + w + 1] * fx) * fy;
  }

  /* ---------- Finding the grid ---------- */

  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  function hull(points) {
    points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = list => {
      const out = [];
      for (const p of list) {
        while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
        out.push(p);
      }
      out.pop();
      return out;
    };
    return half(points).concat(half(points.slice().reverse()));
  }

  // Reduces a convex outline to four corners: removes the side whose neighbours, once extended, add the least area.
  function toQuad(outline) {
    const poly = outline.slice();
    while (poly.length > 4) {
      let best = -1, least = Infinity, corner = null;
      const n = poly.length;
      for (let i = 0; i < n; i++) {
        const a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n], d = poly[(i + 2) % n];
        const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
        if (Math.abs(den) < 1e-6) continue;
        const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
        if (t < 1) continue;
        const p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        const area = Math.abs(cross(b, p, c));
        if (area < least) { least = area; best = i; corner = p; }
      }
      if (best < 0) return null;
      poly[best] = corner;
      poly.splice((best + 1) % n, 1);
    }
    return poly.length === 4 ? poly : null;
  }

  // Clockwise on screen, starting with the corner nearest to the top left.
  function orderCorners(q) {
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    const sorted = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    let first = 0;
    for (let i = 1; i < 4; i++) if (sorted[i][0] + sorted[i][1] < sorted[first][0] + sorted[first][1]) first = i;
    return [0, 1, 2, 3].map(i => sorted[(first + i) % 4]);
  }

  // Projective map from the unit square to a quadrilateral.
  function projection([a, b, c, d]) {
    const sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1];
    const dx1 = b[0] - c[0], dx2 = d[0] - c[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1];
    const den = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
    const m = [b[0] - a[0] + g * b[0], d[0] - a[0] + k * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + k * d[1], a[1]];
    return (u, v) => {
      const z = g * u + k * v + 1;
      return [(m[0] * u + m[1] * v + m[2]) / z, (m[3] * u + m[4] * v + m[5]) / z];
    };
  }

  // Follows the ten lines of each direction inside a rough outline, so that curved paper is straightened too.
  // Returns the 100 crossings, and how much the picture looks like a 9 x 9 grid (0 to 1).
  function fitLines(ink, w, h, quad) {
    const map = projection(quad);
    const REACH = 0.32, STEPS = 32;
    // offset[dir][line] = polynomial giving how far the line strays, in cells, along its length (0 to 9)
    const offset = [[], []];
    const strengths = [];
    for (let dir = 0; dir < 2; dir++) {
      for (let line = 0; line <= 9; line++) {
        const xs = [], ys = [], ws = [];
        for (let seg = 0; seg < 9; seg++) {
          let best = 0, at = 0;
          for (let s = -STEPS; s <= STEPS; s++) {
            const o = REACH * s / STEPS;
            let sum = 0;
            for (let t = 0; t < 12; t++) {
              const along = seg + (t + 0.5) / 12;
              const [x, y] = dir === 0 ? map(along / 9, (line + o) / 9) : map((line + o) / 9, along / 9);
              sum += x < 0 || y < 0 || x > w - 1 || y > h - 1 ? 0 : sample(ink, w, h, x, y);
            }
            const score = sum / 12 * (1 - 0.35 * Math.abs(o) / REACH);
            if (score > best) { best = score; at = o; }
          }
          xs.push(seg + 0.5); ys.push(at); ws.push(best);
        }
        strengths.push(ws.reduce((a, b) => a + b, 0) / 9);
        offset[dir].push(fitCurve(xs, ys, ws));
      }
    }
    const crossings = [];
    for (let r = 0; r <= 9; r++) {
      for (let c = 0; c <= 9; c++) {
        crossings.push(map((c + offset[1][c](r)) / 9, (r + offset[0][r](c)) / 9));
      }
    }
    strengths.sort((a, b) => a - b);
    // The weakest lines tell a real grid from a frame around something else.
    const score = (strengths[0] + strengths[1] + strengths[2] + strengths[3]) / 4;
    return { crossings, score };
  }

  // Weighted parabola, refitted without its outliers.
  function fitCurve(xs, ys, ws) {
    let w = ws.map(v => v * v + 1e-4), f = () => 0;
    for (let round = 0; round < 4; round++) {
      const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      for (let i = 0; i < xs.length; i++) {
        const x = (xs[i] - 4.5) / 4.5, p = [1, x, x * x];
        for (let a = 0; a < 3; a++) {
          for (let b = 0; b < 3; b++) m[a][b] += w[i] * p[a] * p[b];
          m[a][3] += w[i] * p[a] * ys[i];
        }
      }
      m[0][0] += 1e-5; m[1][1] += 1e-3; m[2][2] += 3e-2;
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
          if (a === b) continue;
          const k = m[b][a] / m[a][a];
          for (let c = a; c < 4; c++) m[b][c] -= k * m[a][c];
        }
      }
      const [k0, k1, k2] = [0, 1, 2].map(a => m[a][3] / m[a][a]);
      f = v => { const x = (v - 4.5) / 4.5; return k0 + k1 * x + k2 * x * x; };
      w = ws.map((v, i) => (v * v + 1e-4) / (1 + ((ys[i] - f(xs[i])) / 0.04) ** 2));
    }
    return f;
  }

  // Finds the most convincing 9 x 9 grid of the picture, or null.
  function locate(pic) {
    const { w, h, gray } = pic;
    const size = Math.max(w, h);
    let best = null;
    for (const [radius, drop] of [[size / 40, 0.88], [size / 80, 0.93], [size / 40, 0.96], [size / 20, 0.8]]) {
      const mean = boxMean(gray, w, h, Math.round(radius));
      const mask = new Uint8Array(w * h);
      for (let p = 0; p < w * h; p++) mask[p] = gray[p] < mean[p] * drop ? 1 : 0;
      const ink = boxMean(mask, w, h, 1).map(v => Math.min(1, v * 2));
      const found = groups(mask, w, h, size / 2)
        .map(pixels => {
          let x0 = w, x1 = 0, y0 = h, y1 = 0;
          for (const p of pixels) {
            const x = p % w, y = (p - x) / w;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
          return { pixels, area: (x1 - x0) * (y1 - y0) };
        })
        .filter(g => g.area > w * h * 0.03)
        .sort((a, b) => b.area - a.area)
        .slice(0, 6);
      for (const { pixels } of found) {
        // The ends of each row of pixels are enough to draw the outline.
        const ends = new Map();
        for (const p of pixels) {
          const x = p % w, y = (p - x) / w, e = ends.get(y);
          if (!e) ends.set(y, [x, x]); else { if (x < e[0]) e[0] = x; if (x > e[1]) e[1] = x; }
        }
        const points = [];
        for (const [y, [a, b]] of ends) points.push([a, y], [b, y]);
        const outline = hull(points);
        if (outline.length < 4) continue;
        const quad = toQuad(outline);
        if (!quad) continue;
        const corners = orderCorners(quad);
        const sides = corners.map((p, i) => Math.hypot(p[0] - corners[(i + 1) % 4][0], p[1] - corners[(i + 1) % 4][1]));
        if (Math.min(...sides) < size * 0.12 || Math.max(...sides) > 2.6 * Math.min(...sides)) continue;
        const fit = fitLines(ink, w, h, corners);
        // A photo often shows other grids (yesterday's solution, a crossword): the big one is the subject.
        const area = Math.abs(cross(corners[0], corners[1], corners[2]) + cross(corners[0], corners[2], corners[3])) / 2 / (w * h);
        const rank = fit.score * area ** 0.25;
        if (fit.score > 0.35 && (!best || rank > best.rank)) best = { ...fit, corners, rank };
      }
      if (best && best.score > 0.75) break;
    }
    return best;
  }

  // Straightened picture of the grid, cell by cell.
  function straighten(pic, crossings) {
    const out = { w: SIDE, h: SIDE, gray: new Float32Array(SIDE * SIDE), blue: new Float32Array(SIDE * SIDE), red: new Float32Array(SIDE * SIDE) };
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const a = crossings[r * 10 + c], b = crossings[r * 10 + c + 1], d = crossings[r * 10 + c + 10], e = crossings[r * 10 + c + 11];
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
        const u = (x + 0.5) / CELL, v = (y + 0.5) / CELL;
        const px = (a[0] * (1 - u) + b[0] * u) * (1 - v) + (d[0] * (1 - u) + e[0] * u) * v;
        const py = (a[1] * (1 - u) + b[1] * u) * (1 - v) + (d[1] * (1 - u) + e[1] * u) * v;
        const p = (r * CELL + y) * SIDE + c * CELL + x;
        for (const k of ['gray', 'blue', 'red']) out[k][p] = sample(pic[k], pic.w, pic.h, px, py);
      }
    }
    return out;
  }

  /* ---------- Cutting out the digits ---------- */

  // Darkness of the ink relative to the paper around it (0 = paper, 1 = the darkest ink of the grid).
  function inkLevels(flat) {
    const { gray } = flat;
    // Paper level: the brightest neighbourhood means, spread around.
    const soft = boxMean(gray, SIDE, SIDE, 1);
    const paper = new Float32Array(81);
    for (let i = 0; i < 81; i++) {
      const r = Math.floor(i / 9), c = i % 9, values = [];
      for (let y = 6; y < CELL - 6; y += 2) for (let x = 6; x < CELL - 6; x += 2) values.push(soft[(r * CELL + y) * SIDE + c * CELL + x]);
      values.sort((a, b) => a - b);
      paper[i] = values[Math.floor(values.length * 0.75)];
    }
    const ink = new Float32Array(SIDE * SIDE);
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const p = y * SIDE + x;
      ink[p] = Math.max(0, 1 - gray[p] / Math.max(1, paper[Math.floor(y / CELL) * 9 + Math.floor(x / CELL)]));
    }
    return ink;
  }

  // Picture of the digit of cell `i`, centred and scaled, or null when the cell is empty.
  // `aux` keeps what scaling loses: height, width, position and darkness of the ink.
  function cutCell(flat, ink, i) {
    const r = Math.floor(i / 9), c = i % 9, M = 4, N = CELL - 2 * M;
    const win = new Float32Array(N * N);
    let top = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = ink[(r * CELL + y + M) * SIDE + c * CELL + x + M];
      win[y * N + x] = v;
      if (x > 4 && y > 4 && x < N - 5 && y < N - 5 && v > top) top = v;
    }
    if (top < 0.12) return null;
    const limit = Math.max(0.07, top * 0.42);
    const mask = new Uint8Array(N * N);
    for (let p = 0; p < N * N; p++) mask[p] = win[p] > limit ? 1 : 0;
    const parts = groups(mask, N, N, 5).map(pixels => {
      let x0 = N, x1 = 0, y0 = N, y1 = 0, sx = 0, sy = 0;
      for (const p of pixels) {
        const x = p % N, y = (p - x) / N;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        sx += x; sy += y;
      }
      return { pixels, x0, x1, y0, y1, cx: sx / pixels.length, cy: sy / pixels.length };
    }).filter(g => {
      const gw = g.x1 - g.x0 + 1, gh = g.y1 - g.y0 + 1;
      const edge = g.x0 === 0 || g.y0 === 0 || g.x1 === N - 1 || g.y1 === N - 1;
      // What is left of a grid line: against the border, and either thin or barely entering the cell.
      if (edge && (Math.max(g.x0, N - 1 - g.x1) > N * 0.72 || Math.max(g.y0, N - 1 - g.y1) > N * 0.72)) return false;
      if (edge && (gw <= 4 || gh <= 4)) return false;
      return true;
    });
    if (!parts.length) return null;
    // The digit is the largest part, plus the pieces next to it (a separate bar or a broken stroke).
    const weight = g => g.pixels.length * (1 - 0.6 * Math.hypot(g.cx - N / 2, g.cy - N / 2) / N);
    const main = parts.reduce((a, b) => (weight(b) > weight(a) ? b : a));
    let { x0, x1, y0, y1 } = main;
    if (y1 - y0 + 1 < N * 0.2 && x1 - x0 + 1 < N * 0.2) return null; // a speck
    const kept = new Uint8Array(N * N);
    let area = 0;
    for (const g of parts) {
      const gap = Math.max(main.x0 - g.x1, g.x0 - main.x1, main.y0 - g.y1, g.y0 - main.y1);
      if (g !== main && (gap > 3 || g.pixels.length < main.pixels.length * 0.06)) continue;
      for (const p of g.pixels) kept[p] = 1;
      area += g.pixels.length;
      x0 = Math.min(x0, g.x0); x1 = Math.max(x1, g.x1); y0 = Math.min(y0, g.y0); y1 = Math.max(y1, g.y1);
    }
    // Keeps the soft edges of the strokes, not the neighbours.
    const near = boxMean(kept, N, N, 1);
    const clean = win.map((v, p) => (near[p] > 0 ? Math.min(1, v / top) : 0));
    const w = x1 - x0 + 1, h = y1 - y0 + 1, scale = Math.max(w, h) / 20;
    const patch = new Float32Array(PATCH * PATCH);
    const ox = (x0 + x1) / 2, oy = (y0 + y1) / 2;
    for (let y = 0; y < PATCH; y++) for (let x = 0; x < PATCH; x++) {
      const u = ox + (x - 13.5) * scale, v = oy + (y - 13.5) * scale;
      if (u > -1 && v > -1 && u < N && v < N) patch[y * PATCH + x] = sample(clean, N, N, u, v);
    }
    // Colour of the strokes compared with the paper.
    let blue = 0, red = 0, n = 0, pb = 0, pr = 0, pn = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const p = y * N + x, q = (r * CELL + y + M) * SIDE + c * CELL + x + M;
      if (kept[p]) { blue += flat.blue[q]; red += flat.red[q]; n++; } else if (win[p] < 0.05) { pb += flat.blue[q]; pr += flat.red[q]; pn++; }
    }
    return {
      patch,
      aux: [h / N, w / N, ox / N - 0.5, oy / N - 0.5, area / (w * h), top],
      color: [blue / n - (pn ? pb / pn : 0), red / n - (pn ? pr / pn : 0)],
    };
  }

  function cut(flat) {
    const ink = inkLevels(flat);
    const out = Array.from({ length: 81 }, (_, i) => cutCell(flat, ink, i));
    // Paper grain and shadows leave marks much fainter than the digits.
    const tops = out.filter(Boolean).map(c => c.aux[5]).sort((a, b) => a - b);
    const typical = tops[Math.floor(tops.length * 0.6)] || 0;
    return out.map(c => (c && c.aux[5] > typical * 0.33 ? c : null));
  }

  /* ---------- Recognising the digits ---------- */

  // Unpacks the weights: 8-bit integers with one scale per layer, then the biases as floats.
  function loadNet(packed) {
    const raw = atob(packed.data), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    let at = 0;
    return packed.layers.map(({ shape, scale }, n) => {
      const size = shape.reduce((a, b) => a * b, 1);
      const w = Float32Array.from(new Int8Array(bytes.buffer, at, size), v => v * scale);
      at += size;
      const b = new Float32Array(bytes.slice(at, at + shape[0] * 4).buffer);
      at += shape[0] * 4;
      return { shape, w, b, stride: packed.strides[n] };
    });
  }

  function convolve(x, size, { shape: [outs, ins], w, b, stride }) {
    const S = Math.ceil(size / stride), y = new Float32Array(outs * S * S);
    for (let o = 0; o < outs; o++) {
      const base = o * S * S;
      y.fill(b[o], base, base + S * S);
      for (let i = 0; i < ins; i++) for (let k = 0; k < 9; k++) {
        const v = w[(o * ins + i) * 9 + k], dy = Math.floor(k / 3) - 1, dx = k % 3 - 1;
        // Positions whose neighbour (dx, dy) falls inside the picture.
        const from = dx < 0 ? 1 : 0, to = Math.min(S, Math.floor((size - 1 - dx) / stride) + 1);
        for (let r = dy < 0 ? 1 : 0; r < S && r * stride + dy < size; r++) {
          let p = base + r * S + from, q = i * size * size + (r * stride + dy) * size + dx + from * stride;
          for (let c = from; c < to; c++, p++, q += stride) y[p] += v * x[q];
        }
      }
      for (let p = base; p < base + S * S; p++) if (y[p] < 0) y[p] = 0;
    }
    return { x: y, size: S };
  }

  function dense(x, { shape: [outs, ins], w, b }) {
    const y = new Float32Array(outs);
    for (let o = 0; o < outs; o++) {
      let sum = b[o];
      for (let i = 0; i < ins; i++) sum += w[o * ins + i] * x[i];
      y[o] = sum;
    }
    return y;
  }

  // Probability of each digit (index 0: not a digit) and of being handwritten.
  function classify(net, { patch, aux }) {
    let state = { x: patch, size: PATCH };
    for (const layer of net.slice(0, -2)) state = convolve(state.x, state.size, layer);
    const flat = new Float32Array(state.x.length + aux.length);
    flat.set(state.x); flat.set(aux, state.x.length);
    const z = dense(dense(flat, net[net.length - 2]).map(v => Math.max(0, v)), net[net.length - 1]);
    const top = Math.max(...z.subarray(0, 10));
    const e = Array.from(z.subarray(0, 10), v => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0);
    return { p: e.map(v => v / sum), hand: 1 / (1 + Math.exp(-z[10])) };
  }

  /* ---------- Whole photo ---------- */

  // Quarter turn clockwise of the crossings, so that the next straightened grid is turned the other way.
  function turn(crossings) {
    return crossings.map((_, k) => crossings[(k % 10) * 10 + 9 - Math.floor(k / 10)]);
  }

  // The colour of the ink often settles what the shape leaves open: pen strokes share a colour, prints another.
  function refineByColor(cells) {
    const group = test => {
      const list = cells.filter(c => c && c.digit && test(c.hand));
      return list.length < 3 ? null : [0, 1].map(k => list.map(c => c.color[k]).sort((a, b) => a - b)[list.length >> 1]);
    };
    const ink = group(h => h < 0.1), pen = group(h => h > 0.9);
    if (!ink || !pen) return;
    const gap = Math.hypot(ink[0] - pen[0], ink[1] - pen[1]);
    if (gap < 14) return;
    for (const c of cells) {
      if (!c) continue;
      const toInk = Math.hypot(c.color[0] - ink[0], c.color[1] - ink[1]), toPen = Math.hypot(c.color[0] - pen[0], c.color[1] - pen[1]);
      const odds = Math.log(Math.max(1e-6, c.hand) / Math.max(1e-6, 1 - c.hand)) + 8 * (toInk - toPen) / gap;
      c.hand = 1 / (1 + Math.exp(-odds));
    }
  }

  // Reads a photo. Returns null when no grid is found, otherwise:
  //   cells: 81 x { digit, hand, sure, p } (digit 0: empty), flat: the straightened grid, upright
  function read(rgba, w, h, net) {
    const pic = reduce(rgba, w, h, WORK);
    const found = locate(pic);
    if (!found) return null;
    let best = null, crossings = found.crossings;
    const views = [];
    for (let k = 0; k < 4; k++) {
      const flat = straighten(pic, crossings);
      views.push({ flat, cells: cut(flat) });
      crossings = turn(crossings);
    }
    // Which way is up? A sample of cells rules out most directions; the others are read in full, and the rules
    // of the game decide: only upright does a grid have no digit twice in a row, column or box.
    const legible = p => Math.log(1e-3 + Math.max(...p.slice(1)));
    for (const view of views) {
      const inked = view.cells.filter(Boolean), step = Math.max(1, inked.length / 20);
      let n = 0;
      view.score = 0;
      for (let k = 0; k < inked.length; k += step) { view.score += legible(classify(net, inked[Math.floor(k)]).p); n++; }
      view.score = n ? view.score / n : -99;
    }
    const top = Math.max(...views.map(v => v.score));
    for (const view of views) {
      if (view.score < top - 0.8) continue;
      view.read = view.cells.map(c => {
        if (!c) return null;
        const { p, hand } = classify(net, c);
        return { p, hand, color: c.color, digit: p.indexOf(Math.max(...p)) };
      });
      const digits = view.read.map(c => (c ? c.digit : 0));
      const n = digits.filter(Boolean).length || 1;
      const sum = view.read.reduce((a, c) => a + (c && c.digit ? legible(c.p) : 0), 0);
      view.rank = sum / n - 3 * twins(digits) / n;
      if (!best || view.rank > best.rank) best = view;
    }
    const cells = best.read;
    refineByColor(cells);
    return {
      flat: best.flat,
      cells: cells.map(c => (c
        ? { digit: c.digit, hand: c.digit > 0 && c.hand > 0.5, sure: Math.max(...c.p), sureHand: Math.max(c.hand, 1 - c.hand), p: c.p }
        : { digit: 0, hand: false, sure: 1, sureHand: 1, p: null })),
    };
  }

  // How many digits already appear elsewhere in their row, column or box.
  function twins(digits) {
    return digits.filter((d, i) => d && digits.some((e, j) => e === d && j !== i && (
      Math.floor(i / 9) === Math.floor(j / 9) || i % 9 === j % 9 ||
      (Math.floor(i / 27) === Math.floor(j / 27) && Math.floor(i % 9 / 3) === Math.floor(j % 9 / 3))))).length;
  }

  /* ---------- Checking against the rules ---------- */

  // The printed digits must form a puzzle with a single solution. When they do not, tries the least certain
  // readings first: another digit, a printed digit that is in fact handwritten, or a stain.
  // Returns { givens, written, solutions, doubt } where solutions is 0, 1 or 2 (several).
  function settle(cells, engine) {
    const result = settleDigits(cells, engine), changed = new Set(result.changed);
    // Cells worth a second look: a hesitant reading, a mark left out, or a digit that the rules corrected.
    result.doubt = cells.map((c, i) => changed.has(i) || c.sure < (c.digit ? 0.9 : 0.995) || (c.digit > 0 && c.sureHand < 0.8));
    return result;
  }

  function settleDigits(cells, engine) {
    // Almost nothing printed: the puzzle was copied by hand, so everything written is given.
    if (cells.filter(c => c.digit && !c.hand).length < 8) cells = cells.map(c => ({ ...c, hand: false, sureHand: 1 }));
    const limit = Date.now() + 3000;
    const build = list => ({ givens: list.map(c => (c.hand ? 0 : c.digit)), written: list.map(c => (c.hand ? c.digit : 0)) });
    const count = list => {
      const { givens } = build(list);
      return givens.filter(Boolean).length < 17 ? 2 : engine.countSolutions(givens, 2); // 17 is the proven minimum
    };
    // Once the solution is known, a handwritten digit that was hesitantly read as wrong gets the benefit of the
    // doubt when the right one was a close second. A clearly written mistake stays a mistake.
    const accept = (list, changed) => {
      const built = build(list), solution = engine.solve(built.givens);
      list.forEach((c, i) => {
        if (built.written[i] && built.written[i] !== solution[i] && c.p && c.p[solution[i]] > 0.02) {
          built.written[i] = solution[i];
          changed.push(i);
        } else if (!c.digit && c.p && c.p[solution[i]] > 0.1) { // a digit taken for a stain
          built.written[i] = solution[i];
          changed.push(i);
        }
      });
      return { ...built, solutions: 1, changed };
    };
    const first = count(cells);
    if (first === 1) return accept(cells, []);

    const options = [];
    const cost = (from, to) => Math.log(Math.max(1e-6, from) / Math.max(1e-6, to));
    cells.forEach((c, i) => {
      if (!c.p) return;
      if (c.digit && c.sureHand < 0.98) options.push({ i, cell: { ...c, hand: !c.hand }, cost: cost(c.sureHand, 1 - c.sureHand) });
      if (c.hand) return;
      c.p.forEach((q, d) => {
        if (d !== c.digit && q > 0.002) options.push({ i, cell: { ...c, digit: d, hand: false }, cost: cost(c.p[c.digit], q) });
      });
    });
    options.sort((a, b) => a.cost - b.cost);
    const near = options.slice(0, 40), tries = near.map(o => [o]);
    for (let a = 0; a < Math.min(near.length, 24); a++) for (let b = a + 1; b < Math.min(near.length, 24); b++) {
      if (near[a].i !== near[b].i) tries.push([near[a], near[b]]);
    }
    const price = t => t.reduce((s, o) => s + o.cost, 0);
    tries.sort((a, b) => price(a) - price(b));
    for (const t of tries) {
      if (price(t) > 7 || Date.now() > limit) break;
      const list = cells.slice();
      for (const o of t) list[o.i] = o.cell;
      if (count(list) === 1) return accept(list, t.map(o => o.i));
    }
    return { ...build(cells), solutions: first, changed: [] };
  }

  root.SudokuVision = { reduce, locate, straighten, cut, projection, loadNet, classify, read, settle, CELL, SIDE, PATCH, WORK };
})(typeof self !== 'undefined' ? self : globalThis);
