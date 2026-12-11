/*
 * Chameleon Hue: the page.
 *
 * There is no fetch, XMLHttpRequest, WebSocket, localStorage, sessionStorage,
 * IndexedDB or cookie in this file. The image is read into a canvas in the
 * page and goes nowhere else.
 */
(() => {
  'use strict';

  const I18N = window.CHAMELEON_I18N;
  const { extract, format, isLight } = window.CHAMELEON_PALETTE;

  const $ = (id) => document.getElementById(id);
  const drop = $('drop');
  const dropHint = $('drop-hint');
  const view = $('view');
  const fileInput = $('file');
  const chooseBtn = $('choose');
  const exampleBtn = $('example');
  const removeBtn = $('remove');
  const copyAllBtn = $('copy-all');
  const swatchesEl = $('swatches');
  const statusEl = $('status');
  const chameleon = $('chameleon');
  const countRadios = Array.from(document.querySelectorAll('input[name="count"]'));
  const formatRadios = Array.from(document.querySelectorAll('input[name="format"]'));
  const langRoot = $('lang');
  const langButton = $('lang-button');
  const langList = $('lang-list');
  const langLabel = $('lang-label');
  const langCurrent = $('lang-current');

  const VIEW_MAX = 1400; // longest side of the image as shown, in pixels
  const SAMPLE_MAX = 160; // longest side of the copy used to find the colors
  const PARTS = 6; // body, head, tail, legs, stripes, eye

  // Pick the first supported language from the browser's preferences.
  function detectLang() {
    const wanted = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
    for (const tag of wanted) {
      const lower = String(tag).toLowerCase();
      if (lower.startsWith('zh')) return /hant|-tw|-hk|-mo/.test(lower) ? 'zh-hant' : 'zh';
      const code = lower.split('-')[0];
      if (I18N[code]) return code;
    }
    return 'en';
  }

  let lang = detectLang();
  const t = () => I18N[lang];

  let sample = null; // RGBA bytes of the small copy, or null when there is no image
  let palette = []; // [{ r, g, b, share }]
  let picked = null; // { r, g, b } taken from one point of the image
  let errorKey = ''; // message shown in the drop area
  let flash = null; // { key, until } shown next to the buttons
  let flashTimer = 0;

  // The language menu's options, in the order of the blocks in i18n.js.
  const langOptions = Object.keys(I18N).map((code) => {
    const option = document.createElement('li');
    option.id = `lang-option-${code}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    option.dataset.lang = code;
    option.lang = I18N[code].htmlLang;
    option.textContent = I18N[code].name;
    langList.appendChild(option);
    return option;
  });

  const checkedValue = (radios) => (radios.find((radio) => radio.checked) || radios[0]).value;

  /* ---------- text ---------- */

  function applyLang() {
    const d = t();
    document.documentElement.lang = d.htmlLang;
    document.title = d.title;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = d[el.dataset.i18n];
    });
    view.setAttribute('aria-label', d.imageLabel);
    langLabel.textContent = d.langLabel;
    langCurrent.textContent = d.name;
    langCurrent.lang = d.htmlLang;
    langOptions.forEach((option) => {
      option.setAttribute('aria-selected', String(option.dataset.lang === lang));
    });
    render();
  }

  /* ---------- drawing the page ---------- */

  function swatch(color, index, isPicked) {
    const d = t();
    const value = format(color, checkedValue(formatRadios));
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'swatch';
    if (isLight(color)) button.classList.add('is-light');
    if (isPicked) button.classList.add('is-picked');
    button.style.background = format(color, 'hex');
    button.setAttribute('aria-label', `${d.copy} ${value}`);
    button.copyValue = value;
    if (isPicked) {
      const tag = document.createElement('span');
      tag.className = 'swatch-tag';
      tag.textContent = d.pickedLabel;
      button.appendChild(tag);
    }
    const text = document.createElement('span');
    text.className = 'swatch-value';
    text.textContent = value;
    button.appendChild(text);
    item.appendChild(button);
    return item;
  }

  function render() {
    const d = t();
    const hasImage = sample !== null;

    drop.classList.toggle('is-empty', !hasImage);
    view.hidden = !hasImage;
    dropHint.textContent = errorKey ? d[errorKey] : d.dropHint;
    dropHint.classList.toggle('is-error', Boolean(errorKey));

    swatchesEl.textContent = '';
    palette.forEach((color, index) => swatchesEl.appendChild(swatch(color, index, false)));
    if (picked) swatchesEl.appendChild(swatch(picked, palette.length, true));

    copyAllBtn.hidden = palette.length === 0;
    removeBtn.hidden = !hasImage;
    statusEl.textContent = flash && performance.now() < flash.until ? d[flash.key] : '';

    // Dress the chameleon: each part takes a palette color, going round again
    // when there are fewer colors than parts.
    chameleon.classList.toggle('has-palette', palette.length > 0);
    for (let part = 0; part < PARTS; part += 1) {
      if (palette.length === 0) chameleon.style.removeProperty(`--c${part}`);
      else chameleon.style.setProperty(`--c${part}`, format(palette[part % palette.length], 'hex'));
    }
  }

  function say(key, ms) {
    flash = { key, until: performance.now() + ms };
    clearTimeout(flashTimer);
    flashTimer = setTimeout(render, ms + 50);
    render();
  }

  /* ---------- reading an image ---------- */

  // Single points are read back from this canvas, so ask for a context that is
  // tuned for reading.
  const viewContext = () => view.getContext('2d', { willReadFrequently: true });

  function fit(width, height, max) {
    const scale = Math.min(1, max / Math.max(width, height));
    return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  }

  function recompute() {
    palette = sample ? extract(sample, Number(checkedValue(countRadios))) : [];
    render();
  }

  // `source` is anything a canvas can draw: an ImageBitmap, an <img>, a canvas.
  function show(source, width, height) {
    const [vw, vh] = fit(width, height, VIEW_MAX);
    view.width = vw;
    view.height = vh;
    viewContext().drawImage(source, 0, 0, vw, vh);

    const [sw, sh] = fit(width, height, SAMPLE_MAX);
    const small = document.createElement('canvas');
    small.width = sw;
    small.height = sh;
    const ctx = small.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, sw, sh);
    sample = ctx.getImageData(0, 0, sw, sh).data;

    picked = null;
    errorKey = '';
    recompute();
  }

  function fail() {
    sample = null;
    palette = [];
    picked = null;
    errorKey = 'cantRead';
    render();
  }

  function decodeWithImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        if (img.naturalWidth && img.naturalHeight) resolve(img);
        else reject(new Error('empty image'));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('not an image'));
      };
      img.src = url;
    });
  }

  async function loadFile(file) {
    if (!file) return;
    try {
      let bitmap = null;
      if ('createImageBitmap' in window) {
        try {
          bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        } catch (err) {
          bitmap = null; // some formats (SVG, for one) only decode through <img>
        }
      }
      if (bitmap) {
        show(bitmap, bitmap.width, bitmap.height);
        if (bitmap.close) bitmap.close();
      } else {
        const img = await decodeWithImageElement(file);
        show(img, img.naturalWidth, img.naturalHeight);
      }
    } catch (err) {
      fail();
    }
  }

  function firstImage(list) {
    return Array.from(list || []).find((file) => file && file.type && file.type.startsWith('image/')) || null;
  }

  // An example drawn in code, so the repository ships no photo: a sunset over
  // water with two ridges of hills.
  function drawExample() {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');

    const sky = ctx.createLinearGradient(0, 0, 0, 300);
    sky.addColorStop(0, '#27305f');
    sky.addColorStop(0.55, '#c8587a');
    sky.addColorStop(1, '#f6b25e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 720, 300);

    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(470, 250, 58, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#5b3f72';
    ctx.beginPath();
    ctx.moveTo(0, 300);
    ctx.bezierCurveTo(120, 190, 250, 230, 360, 270);
    ctx.bezierCurveTo(480, 310, 600, 220, 720, 250);
    ctx.lineTo(720, 300);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1f4a52';
    ctx.beginPath();
    ctx.moveTo(0, 300);
    ctx.bezierCurveTo(90, 250, 200, 262, 300, 300);
    ctx.closePath();
    ctx.fill();

    const water = ctx.createLinearGradient(0, 300, 0, 480);
    water.addColorStop(0, '#e58a5c');
    water.addColorStop(0.4, '#7a4f7e');
    water.addColorStop(1, '#1d2a55');
    ctx.fillStyle = water;
    ctx.fillRect(0, 300, 720, 180);

    ctx.fillStyle = 'rgba(255, 233, 168, 0.55)';
    for (let i = 0; i < 7; i += 1) ctx.fillRect(430 - i * 9, 314 + i * 22, 80 + i * 18, 6);

    return canvas;
  }

  /* ---------- copying ---------- */

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      // No clipboard API (for example when the file is opened directly):
      // fall back to a temporary text field and the old command.
      const field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.className = 'sr-only';
      document.body.appendChild(field);
      field.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (err2) {
        ok = false;
      }
      field.remove();
      return ok;
    }
  }

  async function copyAndSay(text) {
    const ok = await copyText(text);
    say(ok ? 'copied' : 'copyFailed', ok ? 1600 : 3200);
  }

  /* ---------- events ---------- */

  chooseBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    loadFile(fileInput.files[0]);
    fileInput.value = '';
  });

  exampleBtn.addEventListener('click', () => {
    const canvas = drawExample();
    show(canvas, canvas.width, canvas.height);
  });

  removeBtn.addEventListener('click', () => {
    sample = null;
    palette = [];
    picked = null;
    errorKey = '';
    view.width = 1;
    view.height = 1;
    render();
  });

  // Dropping works anywhere on the page. Without the preventDefault calls the
  // browser would navigate away to show the dropped file.
  let dragDepth = 0;
  document.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth += 1;
    drop.classList.add('is-over');
  });
  document.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) drop.classList.remove('is-over');
  });
  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', (event) => {
    event.preventDefault();
    dragDepth = 0;
    drop.classList.remove('is-over');
    const files = event.dataTransfer ? event.dataTransfer.files : null;
    if (!files || files.length === 0) return;
    const image = firstImage(files);
    if (image) loadFile(image);
    else fail();
  });

  document.addEventListener('paste', (event) => {
    const image = firstImage(event.clipboardData ? event.clipboardData.files : null);
    if (!image) return;
    event.preventDefault();
    loadFile(image);
  });

  // Click a point of the image to take its color.
  view.addEventListener('click', (event) => {
    if (!sample) return;
    const box = view.getBoundingClientRect();
    const x = Math.min(view.width - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * view.width)));
    const y = Math.min(view.height - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * view.height)));
    const px = viewContext().getImageData(x, y, 1, 1).data;
    if (px[3] === 0) return;
    picked = { r: px[0], g: px[1], b: px[2] };
    copyAndSay(format(picked, checkedValue(formatRadios)));
  });

  swatchesEl.addEventListener('click', (event) => {
    const button = event.target.closest('.swatch');
    if (button) copyAndSay(button.copyValue);
  });

  // The chameleon's parts copy their color too.
  chameleon.addEventListener('click', (event) => {
    const part = event.target.closest('[data-part]');
    if (!part || palette.length === 0) return;
    const color = palette[Number(part.dataset.part) % palette.length];
    copyAndSay(format(color, checkedValue(formatRadios)));
  });

  copyAllBtn.addEventListener('click', () => {
    const kind = checkedValue(formatRadios);
    copyAndSay(palette.map((color) => format(color, kind)).join('\n'));
  });

  countRadios.forEach((radio) => radio.addEventListener('change', recompute));
  formatRadios.forEach((radio) => radio.addEventListener('change', render));

  /* ---------- language menu ---------- */

  // A native <select> on macOS lines the selected item up with the button, so it
  // opens in a different direction each time. This one always opens below the
  // button, in the same order.
  let langActive = 0;

  function setLangActive(index, reveal) {
    langActive = (index + langOptions.length) % langOptions.length;
    langOptions.forEach((option, i) => option.classList.toggle('is-active', i === langActive));
    langList.setAttribute('aria-activedescendant', langOptions[langActive].id);
    if (reveal) langOptions[langActive].scrollIntoView({ block: 'nearest' });
  }

  function openLangMenu() {
    langList.hidden = false;
    langButton.setAttribute('aria-expanded', 'true');
    // When the button sits at the left edge (wrapped on a narrow screen), align the
    // menu to the left so it stays on screen.
    langRoot.classList.remove('align-left');
    if (langList.getBoundingClientRect().left < 8) langRoot.classList.add('align-left');
    // Use all the room below the button, and always open at the first item.
    const room = window.innerHeight - langButton.getBoundingClientRect().bottom - 20;
    langList.style.maxHeight = `${Math.max(200, room)}px`;
    langList.scrollTop = 0;
    setLangActive(Math.max(0, langOptions.findIndex((option) => option.dataset.lang === lang)), false);
    langList.focus({ preventScroll: true });
  }

  function closeLangMenu(returnFocus) {
    if (langList.hidden) return;
    langList.hidden = true;
    langButton.setAttribute('aria-expanded', 'false');
    langList.removeAttribute('aria-activedescendant');
    if (returnFocus) langButton.focus({ preventScroll: true });
  }

  function chooseLang(code) {
    closeLangMenu(true);
    if (!I18N[code] || code === lang) return;
    lang = code;
    applyLang();
  }

  // Safari does not focus a button on click, so the menu would close on focusout
  // and the click would reopen it. Remember whether it was open at pointerdown.
  let langWasOpen = false;
  langButton.addEventListener('pointerdown', () => {
    langWasOpen = !langList.hidden;
  });
  langButton.addEventListener('click', (event) => {
    const wasOpen = event.detail === 0 ? !langList.hidden : langWasOpen;
    if (wasOpen) closeLangMenu(true);
    else openLangMenu();
  });

  langButton.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openLangMenu();
    }
  });

  langList.addEventListener('click', (event) => {
    const option = event.target.closest('[role="option"]');
    if (option) chooseLang(option.dataset.lang);
  });

  langList.addEventListener('mousemove', (event) => {
    const option = event.target.closest('[role="option"]');
    const index = langOptions.indexOf(option);
    if (index >= 0 && index !== langActive) setLangActive(index, false);
  });

  langList.addEventListener('keydown', (event) => {
    const key = event.key;
    if (key === 'ArrowDown') setLangActive(langActive + 1, true);
    else if (key === 'ArrowUp') setLangActive(langActive - 1, true);
    else if (key === 'Home') setLangActive(0, true);
    else if (key === 'End') setLangActive(langOptions.length - 1, true);
    else if (key === 'Enter' || key === ' ') chooseLang(langOptions[langActive].dataset.lang);
    else if (key === 'Escape') closeLangMenu(true);
    else if (key === 'Tab') {
      closeLangMenu(false);
      return;
    } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // type a letter to jump to a language that starts with it
      const letter = key.toLocaleLowerCase();
      for (let step = 1; step <= langOptions.length; step += 1) {
        const index = (langActive + step) % langOptions.length;
        if (langOptions[index].textContent.toLocaleLowerCase().startsWith(letter)) {
          setLangActive(index, true);
          break;
        }
      }
    } else {
      return;
    }
    event.preventDefault();
  });

  // close on an outside click or when focus leaves
  document.addEventListener('pointerdown', (event) => {
    if (!langRoot.contains(event.target)) closeLangMenu(false);
  });
  langRoot.addEventListener('focusout', (event) => {
    if (!langRoot.contains(event.relatedTarget)) closeLangMenu(false);
  });

  /* ---------- start ---------- */

  countRadios.forEach((radio) => {
    radio.checked = radio.value === '6';
  });
  formatRadios.forEach((radio) => {
    radio.checked = radio.value === 'hex';
  });
  applyLang();
})();
