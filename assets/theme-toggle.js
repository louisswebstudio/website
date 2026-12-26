/* theme-toggle.js — wires the light/dark switches in the navbar and the mobile
   menu. The initial theme is already resolved before paint by theme-init.js;
   this file only handles user interaction and persistence.

   Deferred on purpose: nothing here affects the first paint.

   Persistence is a cookie ('ls_theme', 1 year, SameSite=Lax) rather than
   localStorage so the value is available to the document synchronously in
   <head> and would survive a move off a purely static host. */
(function () {
  var COOKIE = 'ls_theme';
  var MAX_AGE = 60 * 60 * 24 * 365;   // 1 year
  var root = document.documentElement;

  var toggles = document.querySelectorAll('.theme-toggle');
  if (!toggles.length) return;

  /* Accessible names per language. The site's language switcher rewrites any
     element carrying data-en/data-fr/data-ar, which would blow away the inline
     SVGs — so the toggle's label is set from JS instead, keyed off <html lang>. */
  var LABELS = {
    en: { toLight: 'Switch to light mode', toDark: 'Switch to dark mode', label: 'Dark mode' },
    fr: { toLight: 'Passer en mode clair', toDark: 'Passer en mode sombre', label: 'Mode sombre' }
  };

  function strings() {
    return LABELS[root.getAttribute('lang')] || LABELS.en;
  }

  function writeCookie(theme) {
    try {
      document.cookie = COOKIE + '=' + theme +
        ';path=/;max-age=' + MAX_AGE + ';SameSite=Lax';
    } catch (e) { /* cookies blocked — the toggle still works for this page */ }
  }

  /* Keep the browser UI (address bar on mobile) in step with the page. */
  function syncMetaThemeColor(theme) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f5f5f5' : '#060607');
  }

  function syncControls(theme) {
    var s = strings();
    for (var i = 0; i < toggles.length; i++) {
      var btn = toggles[i];
      /* aria-pressed describes the control's own state ("dark mode is on"),
         while aria-label says what activating it will do. */
      btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      btn.setAttribute('aria-label', theme === 'light' ? s.toDark : s.toLight);
      btn.setAttribute('title', theme === 'light' ? s.toDark : s.toLight);
    }
    var rowLabels = document.querySelectorAll('.theme-toggle-label');
    for (var j = 0; j < rowLabels.length; j++) rowLabels[j].textContent = s.label;
  }

  function apply(theme, animate) {
    if (animate) {
      root.classList.add('theme-transition');
      window.setTimeout(function () {
        root.classList.remove('theme-transition');
      }, 260);
    }
    root.setAttribute('data-theme', theme);
    syncMetaThemeColor(theme);
    syncControls(theme);
  }

  function onToggle() {
    var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    writeCookie(next);
    apply(next, true);
  }

  for (var i = 0; i < toggles.length; i++) {
    /* Native <button> elements, so Enter/Space and focus order come for free. */
    toggles[i].addEventListener('click', onToggle);
  }

  /* The site defaults to light for every visitor without an ls_theme cookie
     (see theme-init.js), so the OS colour scheme is deliberately not followed —
     dark is only ever reached through this toggle. */

  /* The language switcher swaps <html lang>/dir after load; re-label then. */
  if (window.MutationObserver) {
    new MutationObserver(function () {
      syncControls(root.getAttribute('data-theme') || 'light');
    }).observe(root, { attributes: true, attributeFilter: ['lang'] });
  }

  syncMetaThemeColor(root.getAttribute('data-theme') || 'light');
  syncControls(root.getAttribute('data-theme') || 'light');
})();

/* ── Hero H1 variable-weight cursor hover (v2 style across all pages) ───────
   Splits every hero <h1> into per-word (.wh-word) and per-character (.wh-char)
   spans and thins the variable font weight ("wght" 900 → 200) near the mouse
   cursor, matching home-v2.html. Preserves child elements ([data-en], <br>,
   .hero-h1-line1/.hero-h1-line3) and re-splits automatically on language switch. */
(function () {
  var root = document.documentElement;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var noHover = window.matchMedia && window.matchMedia('(hover: none)').matches;
  var weightTargets = Array.prototype.slice.call(
    document.querySelectorAll('h1:not(.sr-only):not([data-weight-hover]), footer.footer [data-weight-hover]')
  );
  var fitEls = Array.prototype.slice.call(
    document.querySelectorAll('footer.footer [data-fit-text]')
  );

  function fitText(el) {
    el.classList.add('fit-measuring');
    el.style.fontSize = '';
    var avail = el.clientWidth;
    var range = document.createRange();
    range.selectNodeContents(el);
    var used = range.getBoundingClientRect().width;
    if (avail && used) {
      var size = parseFloat(getComputedStyle(el).fontSize);
      el.style.fontSize = (size * avail / used) + 'px';
    }
    el.classList.remove('fit-measuring');
    el.classList.add('fitted');
  }

  var weightState = [];
  var splitting = false;

  if (weightTargets.length) {
    function unwrapWh(el) {
      var words = el.querySelectorAll('.wh-word');
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        var txt = document.createTextNode(w.textContent || '');
        if (w.parentNode) w.parentNode.replaceChild(txt, w);
      }
      var stray = el.querySelectorAll('.wh-char');
      for (var j = 0; j < stray.length; j++) {
        var c = stray[j];
        var cTxt = document.createTextNode(c.textContent || '');
        if (c.parentNode) c.parentNode.replaceChild(cTxt, c);
      }
      el.normalize();
    }

    function hasUnwrappedText(el) {
      var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
      var n;
      while ((n = walker.nextNode())) {
        if (!/\S/.test(n.nodeValue || '')) continue;
        var p = n.parentNode;
        if (!p || !p.classList || !p.classList.contains('wh-char')) return true;
      }
      return false;
    }

    function splitEl(el) {
      var lang = root.getAttribute('lang') || 'fr';
      if (!hasUnwrappedText(el) && el.getAttribute('data-wh-lang') === lang) return;

      splitting = true;
      unwrapWh(el);

      var textNodes = [];
      var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
      var node;
      while ((node = walker.nextNode())) {
        if (/\S/.test(node.nodeValue || '')) textNodes.push(node);
      }

      var rest = 900;
      var near = 200;
      var radius = Number(el.getAttribute('data-radius') || 400);
      var isFit = el.hasAttribute('data-fit-text');
      var letters = [];
      var words = [];

      for (var t = 0; t < textNodes.length; t++) {
        var tn = textNodes[t];
        var parts = (tn.nodeValue || '').split(/(\s+)/);
        var frag = document.createDocumentFragment();
        for (var p = 0; p < parts.length; p++) {
          var part = parts[p];
          if (!part) continue;
          if (/^\s+$/.test(part)) {
            frag.appendChild(document.createTextNode(part));
            continue;
          }
          var wordSpan = document.createElement('span');
          wordSpan.className = 'wh-word';
          var units = Array.from(part);
          for (var u = 0; u < units.length; u++) {
            var chSpan = document.createElement('span');
            chSpan.className = 'wh-char';
            chSpan.textContent = units[u];
            chSpan.style.fontVariationSettings = '"wght" ' + rest;
            wordSpan.appendChild(chSpan);
            letters.push({ span: chSpan, weight: rest });
          }
          words.push(wordSpan);
          frag.appendChild(wordSpan);
        }
        if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
      }

      el.setAttribute('data-wh-lang', lang);

      var centers = [];
      function measure() {
        if (isFit) fitText(el);
        el.classList.add('fit-measuring');
        if (!isFit) {
          for (var w = 0; w < words.length; w++) {
            var wr = words[w].getBoundingClientRect();
            if (wr.width > 0) words[w].style.width = Math.ceil(wr.width) + 'px';
          }
        }
        var box = el.getBoundingClientRect();
        centers = letters.map(function (l) {
          var r = l.span.getBoundingClientRect();
          return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
        });
        el.classList.remove('fit-measuring');
      }

      var existingIdx = -1;
      for (var k = 0; k < weightState.length; k++) {
        if (weightState[k].el === el) { existingIdx = k; break; }
      }
      var st = {
        el: el,
        letters: letters,
        words: words,
        rest: rest,
        near: near,
        radius: radius,
        measure: measure,
        getCenters: function () { return centers; }
      };
      if (existingIdx >= 0) weightState[existingIdx] = st;
      else weightState.push(st);

      measure();
      splitting = false;
    }

    for (var i = 0; i < weightTargets.length; i++) {
      splitEl(weightTargets[i]);
    }

    var mouse = { x: -9999, y: -9999 };
    var weightRunning = false;

    function weightTick() {
      var moving = false;
      for (var s = 0; s < weightState.length; s++) {
        var st = weightState[s];
        var box = st.el.getBoundingClientRect();
        if (!box.width && !box.height) continue;
        var centers = st.getCenters();
        for (var i = 0; i < st.letters.length; i++) {
          var l = st.letters[i];
          var c = centers[i];
          if (!c) continue;
          var d = Math.hypot(mouse.x - (box.left + c.x), mouse.y - (box.top + c.y));
          var k = Math.max(0, 1 - d / st.radius);
          var target = st.rest + (st.near - st.rest) * k * k * (3 - 2 * k);
          l.weight += (target - l.weight) * 0.1;
          if (Math.abs(target - l.weight) > 0.5) moving = true;
          l.span.style.fontVariationSettings = '"wght" ' + l.weight.toFixed(1);
        }
      }
      weightRunning = moving;
      if (moving) requestAnimationFrame(weightTick);
    }

    function kickWeight() {
      if (!weightRunning) {
        weightRunning = true;
        requestAnimationFrame(weightTick);
      }
    }

    if (!reduced && !noHover) {
      window.addEventListener('pointermove', function (e) {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        mouse.x = e.clientX;
        mouse.y = e.clientY;
        kickWeight();
      }, { passive: true });
      document.addEventListener('pointerleave', function () {
        mouse.x = -9999;
        mouse.y = -9999;
        kickWeight();
      });
    }

    var measureQueued = false;
    function queueMeasureAll() {
      if (measureQueued) return;
      measureQueued = true;
      requestAnimationFrame(function () {
        measureQueued = false;
        for (var i = 0; i < weightState.length; i++) weightState[i].measure();
      });
    }

    if (window.ResizeObserver) {
      new ResizeObserver(queueMeasureAll).observe(document.body);
    } else {
      window.addEventListener('resize', queueMeasureAll, { passive: true });
    }

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(queueMeasureAll);
    }

    window.setTimeout(function () {
      for (var i = 0; i < fitEls.length; i++) fitEls[i].classList.add('fitted');
    }, 2500);

    if (window.MutationObserver) {
      var resplitQueued = false;
      var queueResplit = function () {
        if (splitting || resplitQueued) return;
        resplitQueued = true;
        requestAnimationFrame(function () {
          resplitQueued = false;
          for (var i = 0; i < fitEls.length; i++) {
            fitEls[i].classList.remove('fitted');
            fitEls[i].style.fontSize = '';
          }
          for (var j = 0; j < weightTargets.length; j++) splitEl(weightTargets[j]);
        });
      };
      var mo = new MutationObserver(queueResplit);
      mo.observe(root, { attributes: true, attributeFilter: ['lang'] });
      for (var m = 0; m < weightTargets.length; m++) {
        mo.observe(weightTargets[m], { childList: true, subtree: true, characterData: true });
      }
    }
  }

  /* ── Holographic draggable stickers (ported from home-v2.js) ─────────── */
  var stickers = Array.prototype.slice.call(document.querySelectorAll('[data-sticker]'));
  if (stickers.length) {
    var PALETTES = {
      orange: ['#ed4a1c', '#ff6a3d', '#ff8f5e', '#ff4f7a', '#ed4a1c', '#ff7a3d', '#ed4a1c'],
      gold:   ['#ffd23f', '#fff0a0', '#ffb347', '#ffd23f', '#fff6c8', '#ffc21a', '#ffd23f'],
      lime:   ['#c6f432', '#e8ff8a', '#7ff0b0', '#c6f432', '#f5ffb8', '#a8f05a', '#c6f432'],
      pink:   ['#ff7ac6', '#ffb0de', '#c9a6ff', '#ff7ac6', '#ffd0ec', '#ff8fb3', '#ff7ac6'],
      blue:   ['#2e90fa', '#5aa8ff', '#8f7bff', '#2e90fa', '#4fc0ff', '#4f7dff', '#2e90fa']
    };
    function getStickerLabel(el) {
      var lang = root.getAttribute('lang') || 'fr';
      return el.getAttribute('data-label-' + lang) || el.getAttribute('data-label-fr') || '';
    }
    var SHAPES = {
      smile: {
        w: 120, h: 120, d: '<circle cx="60" cy="60" r="52"/>',
        art: function () { return '<circle class="ink" cx="44" cy="50" r="6"/><circle class="ink" cx="76" cy="50" r="6"/><path class="ink-s" d="M38 70c8 14 36 14 44 0"/>'; }
      },
      burst: {
        w: 120, h: 120, d: '<path d="M60 4l10.4 17.4L88 11.5l.3 20.2 20.2.3-9.9 17.6L116 60l-17.4 10.4 9.9 17.6-20.2.3-.3 20.2-17.6-9.9L60 116l-10.4-17.4L32 108.5l-.3-20.2-20.2-.3 9.9-17.6L4 60l17.4-10.4L11.5 32l20.2-.3.3-20.2 17.6 9.9z"/>',
        art: function (el) { return '<text class="ink-t" x="60" y="62" text-anchor="middle" direction="ltr" style="font-size:34px;unicode-bidi:isolate">' + (el.getAttribute('data-big') || '') + '</text><text class="ink-t sub-t" x="60" y="82" text-anchor="middle">' + getStickerLabel(el) + '</text>'; }
      },
      sparkle: {
        w: 120, h: 120, d: '<path d="M60 4c4 30 26 52 56 56-30 4-52 26-56 56-4-30-26-52-56-56 30-4 52-26 56-56z"/>',
        art: function () { return ''; }
      },
      star: {
        w: 120, h: 120, d: '<path d="M60 6l14.1 34.6 37.3 2.7-28.6 24.1 8.9 36.3L60 84l-31.7 19.7 8.9-36.3L8.6 43.3l37.3-2.7z"/>',
        art: function () { return ''; }
      },
      bubble: {
        w: 120, h: 100, d: '<path d="M60 6c28.8 0 52 14 52 36s-23.2 36-52 36c-6 0-12-1-17-2L21.6 96l4-20C14 70 8 58 8 42 8 20 31.2 6 60 6z"/>',
        art: function (el) { return '<text class="ink-t" x="60" y="52" text-anchor="middle" style="font-size:26px">' + getStickerLabel(el) + '</text>'; }
      }
    };
    var measureCtx = document.createElement('canvas').getContext('2d');
    var holoId = 0;

    function renderSticker(el) {
      var lang = root.getAttribute('lang') || 'fr';
      var kind = el.getAttribute('data-sticker');
      var stops = PALETTES[el.getAttribute('data-palette')] || PALETTES.orange;
      var dark = el.getAttribute('data-ink') === 'dark';
      var w, h, shape, art;
      if (kind === 'pill') {
        var fam = 'Inter';
        measureCtx.font = '800 22px ' + fam;
        var text = getStickerLabel(el);
        w = Math.round(measureCtx.measureText(text).width + 56);
        h = 64;
        shape = '<rect x="6" y="6" width="' + (w - 12) + '" height="52" rx="26"/>';
        art = '<text class="ink-t pill-t" x="' + (w / 2) + '" y="40" text-anchor="middle">' + text + '</text>';
      } else {
        var s = SHAPES[kind];
        if (!s) return;
        w = s.w; h = s.h; shape = s.d; art = s.art(el);
      }
      var id = 'holo-shared-' + (++holoId);
      var dispH = Number(el.getAttribute('data-h')) || h;
      var dispW = Math.round(w * dispH / h);
      var grad = stops.map(function (c, idx) {
        return '<stop offset="' + (idx / (stops.length - 1)) + '" stop-color="' + c + '"/>';
      }).join('');
      el.innerHTML =
        '<span class="holo' + (dark ? ' dark' : '') + '" style="width:' + dispW + 'px;height:' + dispH + 'px">' +
        '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + dispW + '" height="' + dispH + '" aria-hidden="true"><defs>' +
        '<linearGradient id="' + id + '-foil" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="' + (w * 0.6) + '" y2="' + (h * 0.6) + '" spreadMethod="reflect" data-foil>' + grad + '</linearGradient>' +
        '<radialGradient id="' + id + '-shine" gradientUnits="userSpaceOnUse" cx="' + (w / 2) + '" cy="' + (h / 2) + '" r="' + (Math.max(w, h) * 0.45) + '" data-shine><stop offset="0" stop-color="#fff" stop-opacity="' + (dark ? 0.7 : 0.95) + '"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
        '<g id="' + id + '-shape">' + shape + '</g></defs>' +
        '<use href="#' + id + '-shape" class="border"/><use href="#' + id + '-shape" style="fill:url(#' + id + '-foil)"/>' +
        '<use href="#' + id + '-shape" class="shine" style="fill:url(#' + id + '-shine)"/><g>' + art + '</g></svg></span>';
      el._holo = { w: w, h: h, foil: el.querySelector('[data-foil]'), shine: el.querySelector('[data-shine]'), x: 0.5, y: 0.5 };
    }

    function makeDraggable(el) {
      var sx = 0, sy = 0, bx = 0, by = 0, id = null;
      el.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        id = e.pointerId;
        el.setPointerCapture(id);
        sx = e.clientX; sy = e.clientY;
        bx = parseFloat(el.style.getPropertyValue('--dx')) || 0;
        by = parseFloat(el.style.getPropertyValue('--dy')) || 0;
        el.classList.add('dragging');
        el._scale = parseFloat(getComputedStyle(el).scale) || 1;
      });
      el.addEventListener('pointermove', function (e) {
        if (e.pointerId !== id) return;
        el.style.setProperty('--dx', (bx + (e.clientX - sx) / el._scale) + 'px');
        el.style.setProperty('--dy', (by + (e.clientY - sy) / el._scale) + 'px');
      });
      function end(e) { if (e.pointerId === id) { id = null; el.classList.remove('dragging'); } }
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    }

    for (var s = 0; s < stickers.length; s++) {
      renderSticker(stickers[s]);
      makeDraggable(stickers[s]);
    }

    if (window.MutationObserver) {
      new MutationObserver(function () {
        for (var i = 0; i < stickers.length; i++) renderSticker(stickers[i]);
      }).observe(root, { attributes: true, attributeFilter: ['lang'] });
    }

    if (!reduced && window.IntersectionObserver) {
      var visibleStickers = new Set();
      var io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var ent = entries[i];
          if (ent.isIntersecting) visibleStickers.add(ent.target);
          else visibleStickers.delete(ent.target);
        }
      });
      for (var v = 0; v < stickers.length; v++) io.observe(stickers[v]);
      var ptr = { x: -1, y: -1, active: false };
      window.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'mouse') { ptr.x = e.clientX; ptr.y = e.clientY; ptr.active = true; }
      }, { passive: true });
      function tickHolo(t) {
        visibleStickers.forEach(function (el) {
          var st = el._holo;
          if (!st || !st.foil || !st.shine) return;
          var r = el.getBoundingClientRect();
          var tx, ty;
          if (ptr.active && !noHover && r.width && r.height) {
            tx = Math.min(1.5, Math.max(-0.5, (ptr.x - r.left) / r.width));
            ty = Math.min(1.5, Math.max(-0.5, (ptr.y - r.top) / r.height));
          } else {
            tx = 0.5 + Math.sin(t / 1600 + r.left / 200) * 0.6;
            ty = 0.5 + Math.cos(t / 2100 + r.top / 200) * 0.6;
          }
          st.x += (tx - st.x) * 0.08;
          st.y += (ty - st.y) * 0.08;
          var ox = (st.x - 0.5) * st.w * 0.9;
          var oy = (st.y - 0.5) * st.h * 0.9;
          st.foil.setAttribute('x1', -ox);
          st.foil.setAttribute('y1', -oy);
          st.foil.setAttribute('x2', st.w * 0.6 - ox);
          st.foil.setAttribute('y2', st.h * 0.6 - oy);
          st.shine.setAttribute('cx', st.x * st.w);
          st.shine.setAttribute('cy', st.y * st.h);
        });
        requestAnimationFrame(tickHolo);
      }
      requestAnimationFrame(tickHolo);
    }
  }

  /* ── Local time in Tangier ───────────────────────────────────────────── */
  var clocks = Array.prototype.slice.call(document.querySelectorAll('[data-local-time]'));
  if (clocks.length) {
    var clockFmt = new Intl.DateTimeFormat('fr-MA', {
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Casablanca'
    });
    function tickClock() {
      var str = clockFmt.format(new Date());
      for (var i = 0; i < clocks.length; i++) clocks[i].textContent = str;
    }
    tickClock();
    window.setInterval(tickClock, 1000);
  }

  /* ── Back to top & WhatsApp float auto-hide at footer ────────────────── */
  var toTops = Array.prototype.slice.call(document.querySelectorAll('[data-to-top]'));
  for (var tt = 0; tt < toTops.length; tt++) {
    toTops[tt].addEventListener('click', function (e) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    });
  }

  var wa = document.querySelector('.wa-float');
  var foot = document.querySelector('footer.footer');
  if (wa && foot) {
    var waQueued = false;
    function updWa() {
      waQueued = false;
      var atFooter = foot.getBoundingClientRect().top < window.innerHeight - 40;
      wa.classList.toggle('hide', !!atFooter);
    }
    function queueWa() {
      if (waQueued) return;
      waQueued = true;
      requestAnimationFrame(updWa);
    }
    window.addEventListener('scroll', queueWa, { passive: true });
    window.addEventListener('resize', queueWa, { passive: true });
    updWa();
  }
})();
