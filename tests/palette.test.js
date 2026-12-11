/* Run with: node tests/palette.test.js */
'use strict';

require('../palette.js');
const { extract, format, isLight } = globalThis.CHAMELEON_PALETTE;

let failed = 0;
let passed = 0;

function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
  }
}

// Build RGBA bytes from [r, g, b, a?, howMany] runs.
function pixels(runs) {
  const out = [];
  runs.forEach(([r, g, b, a, n]) => {
    for (let i = 0; i < n; i += 1) out.push(r, g, b, a);
  });
  return Uint8ClampedArray.from(out);
}

const hexes = (colors) => colors.map((c) => format(c, 'hex'));

// --- extraction ---
const twoTone = pixels([[255, 0, 0, 255, 300], [0, 0, 255, 255, 100]]);
check('two colors, most common first', hexes(extract(twoTone, 2)), ['#FF0000', '#0000FF']);
check('shares', extract(twoTone, 2).map((c) => c.share), [0.75, 0.25]);
check('asking for more than exist', hexes(extract(twoTone, 6)), ['#FF0000', '#0000FF']);
check('one color asked', extract(twoTone, 1).length, 1);
check('single-color image', hexes(extract(pixels([[18, 52, 86, 255, 50]]), 5)), ['#123456']);
check('transparent pixels ignored', hexes(extract(pixels([[0, 255, 0, 0, 500], [10, 10, 10, 255, 5]]), 3)), ['#0A0A0A']);
check('fully transparent image', extract(pixels([[0, 0, 0, 0, 40]]), 4), []);
check('empty input', extract(new Uint8ClampedArray(0), 4), []);

// A small accent color must survive next to a large background.
const accent = pixels([[240, 240, 240, 255, 5000], [30, 30, 30, 255, 3000], [230, 40, 40, 255, 60]]);
check('small accent kept', hexes(extract(accent, 3)), ['#F0F0F0', '#1E1E1E', '#E62828']);

// A smooth gradient gives the requested number of distinct colors.
const ramp = [];
for (let i = 0; i < 256; i += 1) ramp.push([i, 80, 255 - i, 255, 4]);
const gradient = extract(pixels(ramp), 5);
check('gradient count', gradient.length, 5);
check('gradient colors differ', new Set(hexes(gradient)).size, 5);
check('shares sum to one', Math.round(gradient.reduce((sum, c) => sum + c.share, 0) * 1000), 1000);
check('deterministic', hexes(extract(pixels(ramp), 5)), hexes(gradient));

// --- formatting ---
const teal = { r: 12, g: 150, b: 136 };
check('hex', format(teal, 'hex'), '#0C9688');
check('rgb', format(teal, 'rgb'), 'rgb(12, 150, 136)');
check('hsl', format(teal, 'hsl'), 'hsl(174, 85%, 32%)');
check('hsl of grey', format({ r: 128, g: 128, b: 128 }, 'hsl'), 'hsl(0, 0%, 50%)');
check('hsl of red', format({ r: 255, g: 0, b: 0 }, 'hsl'), 'hsl(0, 100%, 50%)');
check('unknown kind falls back to hex', format(teal, 'nope'), '#0C9688');
check('white is light', isLight({ r: 255, g: 255, b: 255 }), true);
check('navy is dark', isLight({ r: 10, g: 20, b: 80 }), false);
check('yellow is light', isLight({ r: 250, g: 220, b: 40 }), true);

// --- speed ---
const big = new Uint8ClampedArray(200 * 200 * 4);
let seed = 7;
for (let i = 0; i < big.length; i += 1) {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  big[i] = i % 4 === 3 ? 255 : seed % 256;
}
const started = Date.now();
check('noise image count', extract(big, 8).length, 8);
console.log(`200x200 noise image: ${Date.now() - started} ms`);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
