// ── Shared site chrome: language switcher + mobile menu + scroll reveal ──
// Used by index.html sub-pages (privacy.html, terms.html, project pages).

(function () {
  // ── LANGUAGE SWITCHER ──
  const translations = {
    en: { flagSrc: 'https://flagcdn.com/w40/us.png', code: 'EN' },
    fr: { flagSrc: 'https://flagcdn.com/w40/fr.png', code: 'FR' }
  };

  const waMessages = {
    generic: { en: 'Hi, I want to start a project.', fr: 'Bonjour, je souhaite démarrer un projet.' },
    hero:    { en: 'Hi, I want a website that can bring me clients.', fr: "Bonjour, je veux un site web qui m'apporte des clients." }
  };

  // Default = the page's own <html lang>. It is what Googlebot indexes, so it
  // must match the title and description in the HTML.
  let currentLang = localStorage.getItem('ls_lang') || document.documentElement.lang;

  window.toggleLang = function () {
    const s = document.getElementById('langSwitcher');
    if (s) s.classList.toggle('open');
  };

  document.addEventListener('click', function (e) {
    const s = document.getElementById('langSwitcher');
    if (s && !s.contains(e.target)) s.classList.remove('open');
  });

  window.setLang = function (lang, auto) {
    if (!translations[lang]) lang = 'fr';
    currentLang = lang;
    if (!auto) localStorage.setItem('ls_lang', lang); // save real choices only

    const flag = document.getElementById('activeFlagImg');
    const code = document.getElementById('activeLangCode');
    // alt has to move with src, otherwise the badge announces the previous
    // language (it was hardcoded alt="EN" while showing the French flag).
    if (flag) { flag.src = translations[lang].flagSrc; flag.alt = translations[lang].code; }
    if (code) code.textContent = translations[lang].code;

    ['en', 'fr'].forEach(function (l) {
      const opt = document.getElementById('opt-' + l);
      if (opt) opt.classList.toggle('active', l === lang);
    });

    const s = document.getElementById('langSwitcher');
    if (s) s.classList.remove('open');

    applyTranslations(lang);
  };

  function applyTranslations(lang) {
    document.querySelectorAll('[data-en]').forEach(function (el) {
      const val = el.getAttribute('data-' + lang);
      if (val === null) return;
      if (val.includes('<') || el.children.length > 0) {
        el.innerHTML = val;
      } else {
        el.textContent = val;
      }
    });

    document.querySelectorAll('[data-wa-type]').forEach(function (el) {
      const msgs = waMessages[el.getAttribute('data-wa-type')] || waMessages.generic;
      el.setAttribute('href', 'https://wa.me/212716490397?text=' + encodeURIComponent(msgs[lang] || msgs.en));
    });

    document.documentElement.lang = lang;
    document.documentElement.dir = 'ltr';

    // Per-page localized <title> via data attributes on the <title> element.
    const titleEl = document.querySelector('title[data-en]');
    if (titleEl) {
      const t = titleEl.getAttribute('data-' + lang);
      if (t) document.title = t;
    }

    // Keep the meta description in the same language as the title and the body.
    // Without this the description stayed French while JS translated everything
    // else, so the snippet Google rendered contradicted the page it sat on.
    // Also covers og:/twitter: so link previews match what the visitor lands on.
    document.querySelectorAll('meta[data-en]').forEach(function (m) {
      const v = m.getAttribute('data-' + lang);
      if (v) m.setAttribute('content', v);
    });
  }

  // ── MOBILE MENU ──
  const hamburgerBtn = document.getElementById('hamburgerBtn');
  const mobileMenu = document.getElementById('mobileMenu');
  const mobileClose = document.getElementById('mobileMenuClose');
  const mobileMenuOverlay = document.getElementById('mobileMenuOverlay');

  function openMobileMenu() {
    mobileMenu.classList.add('open');
    if (mobileMenuOverlay) mobileMenuOverlay.classList.add('open');
    hamburgerBtn.classList.add('open');
    hamburgerBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
  }
  function closeMobileMenu() {
    mobileMenu.classList.remove('open');
    if (mobileMenuOverlay) mobileMenuOverlay.classList.remove('open');
    hamburgerBtn.classList.remove('open');
    hamburgerBtn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }
  if (hamburgerBtn && mobileMenu) {
    hamburgerBtn.addEventListener('click', function () {
      mobileMenu.classList.contains('open') ? closeMobileMenu() : openMobileMenu();
    });
    if (mobileClose) mobileClose.addEventListener('click', closeMobileMenu);
    if (mobileMenuOverlay) mobileMenuOverlay.addEventListener('click', closeMobileMenu);
    document.querySelectorAll('.mobile-menu-link, .mobile-menu-cta').forEach(function (el) {
      el.addEventListener('click', closeMobileMenu);
    });
  }

  // ── SCROLL REVEAL ──
  const revealEls = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && revealEls.length) {
    const obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); }
      });
    }, { threshold: 0.05 });
    revealEls.forEach(function (el) { obs.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('visible'); });
  }

  // ── INIT ──
  (function init() {
    let saved = localStorage.getItem('ls_lang');
    if (!saved) {
    // No saved choice: use this page's own language, <html lang>. Never switch on
    // the browser language: Googlebot crawls as en-US and would index French-
    // targeted pages in English.
      saved = document.documentElement.lang;
    }
    window.setLang(saved, true);
  })();
})();
