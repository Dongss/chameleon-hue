/*
 * Chameleon Hue: palette extraction and color formatting.
 *
 * Pure functions with no DOM access, so the same file runs in the page and in
 * `node tests/palette.test.js`. Nothing here touches the network or storage.
 */
(function (root) {
  'use strict';

  /* ---------- sRGB <-> OKLab ---------- */

  function toLinear(c) {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function fromLinear(v) {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, c)) * 255);
  }

  // OKLab is used for clustering because equal distances in it look about
  // equally different to the eye, which plain RGB does not give.
  function rgbToOklab(r, g, b) {
    const lr = toLinear(r);
    const lg = toLinear(g);
    const lb = toLinear(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }

  function oklabToRgb(L, a, b) {
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return [
      fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ];
  }

  /*
   * extract(data, count)
   *
   *   data   RGBA bytes, as returned by canvas getImageData().data
   *   count  how many colors to look for
   *
   * Returns up to `count` colors as { r, g, b, share }, most common first.
   * `share` is the fraction of the opaque pixels closest to that color.
   * Fewer colors come back when the image has fewer distinct ones.
   *
   * The result is deterministic: the same pixels always give the same palette.
   */
  function extract(data, count) {
    // 1. Fold the pixels into a 32x32x32 color grid. Clustering a few thousand
    //    cells is much faster than clustering every pixel, with no visible loss.
    const SIZE = 32 * 32 * 32;
    const n = new Float64Array(SIZE);
    const sr = new Float64Array(SIZE);
    const sg = new Float64Array(SIZE);
    const sb = new Float64Array(SIZE);
    let total = 0;
    for (let i = 0; i + 3 < data.length; i += 4) {
      if (data[i + 3] < 128) continue; // skip transparent pixels
      const cell = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      n[cell] += 1;
      sr[cell] += data[i];
      sg[cell] += data[i + 1];
      sb[cell] += data[i + 2];
      total += 1;
    }
    if (total === 0) return [];

    const points = [];
    for (let cell = 0; cell < SIZE; cell += 1) {
      if (n[cell] === 0) continue;
      const lab = rgbToOklab(sr[cell] / n[cell], sg[cell] / n[cell], sb[cell] / n[cell]);
      points.push({ L: lab[0], a: lab[1], b: lab[2], w: n[cell] });
    }
    const k = Math.max(1, Math.min(Math.floor(count) || 1, points.length));

    const dist2 = (p, c) => (p.L - c.L) * (p.L - c.L) + (p.a - c.a) * (p.a - c.a) + (p.b - c.b) * (p.b - c.b);

    // 2. Starting centers: the most common color, then repeatedly the color
    //    that is both far from every center so far and reasonably common.
    let first = 0;
    for (let i = 1; i < points.length; i += 1) if (points[i].w > points[first].w) first = i;
    const centers = [{ L: points[first].L, a: points[first].a, b: points[first].b }];
    const nearest = points.map((p) => dist2(p, centers[0]));
    while (centers.length < k) {
      let best = -1;
      let bestScore = 0;
      for (let i = 0; i < points.length; i += 1) {
        const score = nearest[i] * Math.sqrt(points[i].w);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best === -1) break; // every remaining color already is a center
      const c = { L: points[best].L, a: points[best].a, b: points[best].b };
      centers.push(c);
      for (let i = 0; i < points.length; i += 1) nearest[i] = Math.min(nearest[i], dist2(points[i], c));
    }

    // 3. k-means: assign each color to its nearest center, move each center to
    //    the weighted mean of its colors, repeat until nothing moves.
    const owner = new Int32Array(points.length).fill(-1);
    let weights = [];
    for (let round = 0; round < 30; round += 1) {
      let moved = false;
      for (let i = 0; i < points.length; i += 1) {
        let best = 0;
        let bestD = Infinity;
        for (let c = 0; c < centers.length; c += 1) {
          const d = dist2(points[i], centers[c]);
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        if (owner[i] !== best) {
          owner[i] = best;
          moved = true;
        }
      }
      const sums = centers.map(() => ({ L: 0, a: 0, b: 0, w: 0 }));
      for (let i = 0; i < points.length; i += 1) {
        const s = sums[owner[i]];
        const p = points[i];
        s.L += p.L * p.w;
        s.a += p.a * p.w;
        s.b += p.b * p.w;
        s.w += p.w;
      }
      weights = sums.map((s) => s.w);
      sums.forEach((s, c) => {
        if (s.w > 0) centers[c] = { L: s.L / s.w, a: s.a / s.w, b: s.b / s.w };
      });
      if (!moved) break;
    }

    return centers
      .map((c, i) => {
        const rgb = oklabToRgb(c.L, c.a, c.b);
        return { r: rgb[0], g: rgb[1], b: rgb[2], share: weights[i] / total };
      })
      .filter((color) => color.share > 0)
      .sort((x, y) => y.share - x.share);
  }

  /* ---------- formatting ---------- */

  const hex2 = (v) => v.toString(16).padStart(2, '0').toUpperCase();

  function toHsl(r, g, b) {
    const R = r / 255;
    const G = g / 255;
    const B = b / 255;
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0;
    let s = 0;
    if (d > 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === R) h = ((G - B) / d) % 6;
      else if (max === G) h = (B - R) / d + 2;
      else h = (R - G) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return [Math.round(h) % 360, Math.round(s * 100), Math.round(l * 100)];
  }

  // kind: 'hex' | 'rgb' | 'hsl'
  function format(color, kind) {
    if (kind === 'rgb') return `rgb(${color.r}, ${color.g}, ${color.b})`;
    if (kind === 'hsl') {
      const hsl = toHsl(color.r, color.g, color.b);
      return `hsl(${hsl[0]}, ${hsl[1]}%, ${hsl[2]}%)`;
    }
    return `#${hex2(color.r)}${hex2(color.g)}${hex2(color.b)}`;
  }

  // Whether dark or light text reads better on top of this color.
  function isLight(color) {
    const lum = 0.2126 * toLinear(color.r) + 0.7152 * toLinear(color.g) + 0.0722 * toLinear(color.b);
    return lum > 0.36;
  }

  root.CHAMELEON_PALETTE = { extract, format, isLight };
})(typeof window !== 'undefined' ? window : globalThis);
