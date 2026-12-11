# AGENTS.md

Guidance for coding agents working in this repository.

## What this is

Chameleon Hue is a single static page. The user drops, pastes or chooses an image, and the page shows its main colors as swatches. Clicking a swatch copies its value, and clicking a point of the image picks the color at that spot. A chameleon drawn in SVG takes on the palette.

It is published with GitHub Pages from the root of the `main` branch at <https://dongss.github.io/chameleon-hue/>. There is no backend, no build step and no `package.json`.

## Files

```
index.html             page structure, the chameleon SVG and the default (English) strings
style.css              styles
i18n.js                interface strings for every language
palette.js             palette extraction and color formatting; pure functions, no DOM
app.js                 the page: reading images, rendering, buttons, language menu
tests/palette.test.js  tests for palette.js
favicon.svg            icon
fonts/                 subset LXGW WenKai (two weights) and its license, OFL.txt
tools/subset_font.py   rebuilds the font subset
.nojekyll              tells GitHub Pages to publish the files as they are
```

## Rules that must keep holding

- No network. Do not add `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, analytics, CDN links, web fonts or any third-party resource. The image must never leave the page.
- No storage. Do not add `localStorage`, `sessionStorage`, `IndexedDB`, cookies or a service worker. The language choice and the options are deliberately not saved.
- Keep the Content Security Policy in `index.html` as strict as it is (`default-src 'none'`, `connect-src 'none'`). `img-src` allows `blob:` only so that formats `createImageBitmap` cannot decode can go through an `<img>` element. Because of `style-src 'self'`, inline `<style>` blocks and `style=""` attributes do not work. Use classes, or set styles from JavaScript through `element.style`.
- Keep every asset path relative. The site is served from a subpath.
- The repository ships no photo. The example image is drawn in code by `drawExample` in `app.js`.

## Palette extraction

- `extract` in `palette.js` folds the pixels into a coarse color grid and runs k-means on the grid cells in OKLab space. It must stay deterministic: the same pixels always give the same palette, so do not introduce `Math.random`.
- It returns fewer colors than asked for when the image has fewer distinct ones. The page relies on that.
- Colors come back most common first. The chameleon's parts take them in that order (body, head, tail, legs, stripes, eye) and go round again when there are fewer colors than parts.
- After changing `palette.js`, add a test for the change and run the tests.

## Interface text

- All strings live in `i18n.js`. `index.html` repeats the English ones. That is what link previews, search engines and browsers without JavaScript see; the script then switches to the browser's language. Change both together.
- Every language block must have exactly the same keys as `en`.
- Tone: plain and functional. Keep the headline short. Do not personify the chameleon, and do not add jokes, slogans, hint lines or credits.
- In Latin-script languages use the straight apostrophe `'`. The curly one is full-width in this font.
- The language menu is a custom listbox (a button plus `role="listbox"`), not a native `<select>`, so it always opens below the button in the same order on every platform. Keep it usable from the keyboard.
- The menu lists languages in the order of the blocks in `i18n.js`: English first, then Latin-script languages alphabetically by their own name, then other scripts.
- To add a language, copy an existing block and use the lowercase primary language subtag as its key. It appears in the menu automatically. Browser language detection is `detectLang` in `app.js`; Chinese variants are handled there as a special case.
- Translations other than Simplified Chinese and English were machine-made and have not been reviewed by native speakers.

## Font subset

`fonts/` holds only the glyphs the interface uses. After changing any string in `index.html` or `i18n.js`, rebuild it:

```bash
npm install --no-save @fontsource/lxgw-wenkai
pip install fonttools brotli
python3 tools/subset_font.py
```

The script prints the characters the source font lacks, if any. Characters outside the subset fall back to a system font, so a stale subset degrades the look but breaks nothing. Color values use the system monospace font.

## Checking a change

```bash
node tests/palette.test.js
node --check app.js && node --check i18n.js && node --check palette.js
python3 -m http.server 8000   # then open http://localhost:8000
```

Then check by hand:

- the example image, a file chosen with the button, a file dropped on the page and an image pasted from the clipboard;
- a file that is not an image shows the error in the drop area;
- each number of colors and each format;
- clicking a swatch, a point of the image, a part of the chameleon and the copy-all button;
- each language in the menu, at a desktop width and at about 360 px;
- the console shows no errors, and the Network panel shows no requests after the page has loaded.

## Commits

- Commit and push only when asked.
- Never commit local file paths, user or host names, email addresses, keys or tokens. Do not mention the local setup in any committed file.
- The project is MIT licensed (`LICENSE`). `fonts/OFL.txt` must stay next to the font files.
