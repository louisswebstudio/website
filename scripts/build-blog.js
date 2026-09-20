#!/usr/bin/env node
/**
 * build-blog.js — Static blog generator for Louiss Web Studio.
 *
 * Pulls "post" documents from Sanity (project 72a3cb7n / dataset production,
 * public read — no token) and writes:
 *   - blog/index.html            → article listing (cards)
 *   - blog/{slug}/index.html     → one static page per post
 * then refreshes the /blog URLs in sitemap.xml.
 *
 * The generated markup reuses the exact header/nav/footer/fonts/CSS design
 * system from the existing site pages (see SHELL_CSS + nav/footer below), so
 * the blog is visually consistent with the rest of the studio site.
 *
 * There is no bundler / Tailwind step in this project (pages ship inline CSS),
 * so this script is the whole "build". Run with: npm run build:blog
 */

import { createClient } from '@sanity/client';
import imageUrlBuilder from '@sanity/image-url';
import { toHTML } from '@portabletext/to-html';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://www.louisswebstudio.com';
const ORG = 'Louiss Web Studio';
const LOGO_URL = `${SITE}/logo.png`;

const client = createClient({
  projectId: '72a3cb7n',
  dataset: 'production',
  apiVersion: '2024-01-01',
  useCdn: true,
});
const builder = imageUrlBuilder(client);
const urlFor = (src) => builder.image(src);

/* ── helpers ───────────────────────────────────────────────────────────── */
const esc = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const attr = (s = '') => esc(s).replace(/'/g, '&#39;');

// Renders width/height attrs for an image scaled to targetWidth, using the
// source asset's aspect ratio (from Sanity metadata) to avoid layout shift.
const sizeAttrs = (image, targetWidth) => {
  const dims = image?.asset?.metadata?.dimensions;
  if (!dims?.width || !dims?.height) return '';
  const h = Math.round((targetWidth * dims.height) / dims.width);
  return ` width="${targetWidth}" height="${h}"`;
};

// Keeps meta descriptions within Google's ~150-char snippet width so Sanity
// copy that runs long doesn't get truncated mid-word in search results.
const truncateDesc = (s = '', max = 150) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : max - 1)}…`;
};

// French long-form date, e.g. "2 juillet 2026"
const frDate = (iso) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
};

// 200 wpm is the usual French prose reading rate; rounded up so a short post
// never advertises "0 min".
const readingTime = (body) => {
  if (!Array.isArray(body)) return 0;
  let words = 0;
  for (const block of body) {
    if (block?._type !== 'block' || !Array.isArray(block.children)) continue;
    for (const child of block.children) {
      if (typeof child?.text === 'string') {
        words += child.text.split(/\s+/).filter(Boolean).length;
      }
    }
  }
  return words ? Math.max(1, Math.round(words / 200)) : 0;
};

const readingLabel = (mins) => (mins ? `${mins} min de lecture` : '');

const slugifyHeading = (s = '') =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

// Adds stable ids to the rendered <h2>s and returns the anchor list the table
// of contents is built from. Portable Text has no heading ids of its own.
const withHeadingIds = (html) => {
  const toc = [];
  const out = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_m, inner) => {
    const text = inner.replace(/<[^>]*>/g, '').trim();
    const base = slugifyHeading(text) || `section-${toc.length + 1}`;
    let id = base;
    for (let n = 2; toc.some((t) => t.id === id); n++) id = `${base}-${n}`;
    toc.push({ id, text });
    return `<h2 id="${id}">${inner}</h2>`;
  });
  return { html: out, toc };
};

/* ── Portable Text → HTML ──────────────────────────────────────────────── */
const ptComponents = {
  types: {
    image: ({ value }) => {
      if (!value?.asset) return '';
      const src = urlFor(value).width(1200).fit('max').format('webp').quality(75).url();
      return `<img src="${esc(src)}" alt="${attr(value.alt || '')}"${sizeAttrs(value, 1200)} loading="lazy" />`;
    },
  },
  block: {
    blockquote: ({ children }) => `<blockquote>${children}</blockquote>`,
  },
  marks: {
    link: ({ children, value }) => {
      const href = value?.href || '#';
      // Same-origin absolute URLs are internal: authors often paste the full
      // https://www.louisswebstudio.com/... link, which would otherwise open
      // the site's own pages in a new tab.
      const ext =
        /^https?:\/\//i.test(href) &&
        !/^https?:\/\/(www\.)?louisswebstudio\.com(\/|$)/i.test(href);
      const rel = ext ? ' target="_blank" rel="noopener"' : '';
      return `<a href="${attr(href)}"${rel}>${children}</a>`;
    },
  },
};

const renderBody = (body) =>
  Array.isArray(body) && body.length
    ? toHTML(body, { components: ptComponents })
    : '';

/* ── Shared design system (verbatim from the existing site pages) ──────── */
/* $R is replaced with the relative path back to site root:
   "../" for /blog/index.html, "../../" for /blog/{slug}/index.html          */

const SHELL_CSS = `
/* ─── RESET ─────────────────────────────────────────── */
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
html {
  scroll-behavior: smooth;
  /* The decorative glows are scaled-up gradient boxes now (they used to be
     small boxes with a wide filter: blur). A filter's ink overflow does not
     count toward scrollable overflow, but a transform's does — so without this
     the glows that sit in non-clipping sections inflate documentElement
     .scrollWidth. body's overflow-x:hidden already stops the page being panned;
     clip additionally makes the box non-scrollable so the width never grows.
     Browsers without overflow:clip (Safari < 16) fall back to that same
     body-level clipping, which is the behaviour they already shipped. */
  overflow-x: clip;
}
body { background: #060607; color: #fff; font-family: 'Inter', sans-serif; overflow-x: hidden; max-width: 100%; }
/* Form controls don't inherit the page font by default; without this they fall
   back to the UA font (Arial), outside the Satoshi/Inter type system. */
button, input, select, textarea { font-family: inherit; }

/* ─── TOKENS ─────────────────────────────────────────── */
:root {
  --blue: #3b82f6; --dark: #0a0a0a; --card: #1a1a1a; --card2: #111111;
  --border: rgba(255,255,255,0.05); --muted: #a3a3a3; --muted2: #737373;
}

/* ─── NAV ────────────────────────────────────────────── */
nav { position: fixed; top: 0; left: 0; right: 0; z-index: 100; background: transparent; padding-top: 16px; display: flex; justify-content: center; pointer-events: none; }
.nav-inner { display: flex; align-items: center; background: rgba(18,18,18,0.90); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border: 1px solid rgba(255,255,255,0.12); border-radius: 50px; padding: 10px 14px 10px 28px; gap: 0; width: fit-content; min-width: 780px; max-width: calc(100vw - 48px); pointer-events: all; }
.logo { display: flex; align-items: center; gap: 4px; text-decoration: none; white-space: nowrap; }
.nav-links { display: flex; gap: 36px; align-items: center; padding: 0; margin-left: 56px; }
.nav-link { color: rgba(255,255,255,0.55); font-size: 14px; text-decoration: none; transition: color .2s; white-space: nowrap; }
.nav-link:hover { color: rgba(255,255,255,0.90); }
.nav-right { display: flex; align-items: center; gap: 16px; margin-left: 56px; }

/* Primary button */
.btn-primary { display: inline-flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #2563eb, #3b82f6); color: #fff; padding: 14px 28px; border-radius: 9999px; font-size: 15px; font-weight: 600; line-height: 1; min-height: 48px; text-decoration: none; border: none; cursor: pointer; box-shadow: 0 0 20px rgba(37,99,235,0.25); transition: opacity .2s, transform .15s, box-shadow .2s; white-space: nowrap; }
.btn-primary:hover { opacity: 0.9; transform: translateY(-2px); box-shadow: 0 4px 24px rgba(37,99,235,0.4); }

/* Hamburger */
.hamburger-btn { display: none; width: 38px; height: 38px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.05); cursor: pointer; flex-direction: column; justify-content: center; align-items: center; gap: 5px; flex-shrink: 0; transition: background .2s; padding: 0; }
.hamburger-btn:hover { background: rgba(255,255,255,0.1); }
.hamburger-bar { display: block; width: 17px; height: 1.5px; background: #fff; border-radius: 2px; transition: transform .32s cubic-bezier(.16,1,.3,1), opacity .22s; transform-origin: center; }
.hamburger-btn.open .hamburger-bar:nth-child(1) { transform: translateY(6.5px) rotate(45deg); }
.hamburger-btn.open .hamburger-bar:nth-child(2) { opacity: 0; transform: scaleX(0); }
.hamburger-btn.open .hamburger-bar:nth-child(3) { transform: translateY(-6.5px) rotate(-45deg); }

/* Mobile drawer */
.mobile-menu-overlay { position: fixed; inset: 0; z-index: 199; background: rgba(0,0,0,0.6); opacity: 0; pointer-events: none; transition: opacity .35s ease; }
.mobile-menu-overlay.open { opacity: 1; pointer-events: all; }
.mobile-menu { position: fixed; top: 0; right: 0; height: 100dvh; width: 60vw; max-width: 280px; z-index: 200; background: #0d0d0f; border-left: 1px solid rgba(255,255,255,0.07); padding: 16px; display: none; flex-direction: column; overflow: hidden; transform: translateX(calc(100% + 20px)); transition: transform .4s cubic-bezier(.16,1,.3,1); pointer-events: none; }
.mobile-menu.open { transform: translateX(0); pointer-events: all; }
.menu-top { display: flex; justify-content: flex-end; align-items: center; min-height: 48px; flex-shrink: 0; }
.menu-center { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 8px; }
.menu-bottom { display: flex; justify-content: center; padding-bottom: max(16px, env(safe-area-inset-bottom)); flex-shrink: 0; }
.mobile-menu-close { width: 44px; height: 44px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.06); cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background .2s; }
.mobile-menu-link { display: flex; align-items: center; justify-content: center; padding: 14px 0; width: 100%; font-size: 20px; font-weight: 500; color: rgba(255,255,255,0.7); text-decoration: none; text-align: center; transition: color .2s; }
.mobile-menu-link:hover { color: #fff; }
.mobile-menu-cta { display: flex; align-items: center; justify-content: center; width: 100%; max-width: 220px; background: var(--blue); color: #fff; padding: 14px 20px; border-radius: 9999px; font-size: 15px; font-weight: 600; text-decoration: none; transition: opacity .2s; }
.mobile-menu-cta:hover { opacity: .88; }

@media (max-width: 768px) {
  .hamburger-btn { display: flex; }
  .mobile-menu { display: flex; }
  body.menu-open { overflow: hidden; }
  .nav-links { display: none; }
}
@media (max-width: 767px) {
  nav { padding-top: 0; background: rgba(14,14,14,0.95); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); }
  .nav-inner { width: 100% !important; max-width: 100% !important; min-width: unset !important; border-radius: 0 !important; border: none !important; border-bottom: 1px solid rgba(255,255,255,0.08) !important; background: transparent !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; padding: 0 20px !important; height: 60px; }
  .nav-right { margin-left: auto; gap: 16px; }
  .logo img { height: 16px; width: auto; }
  .nav-right .btn-primary { display: none !important; }
  .hamburger-btn { border: none !important; background: transparent !important; width: 36px !important; height: 36px !important; }
  .hamburger-bar { width: 22px !important; height: 2px !important; }
  .mobile-menu-overlay { display: none !important; }
  .mobile-menu { top: 0 !important; left: 0 !important; right: 0 !important; width: 100% !important; max-width: 100% !important; height: 100% !important; border-left: none !important; background: rgba(14,14,14,0.98); padding: 0 24px 40px 24px; z-index: 999; opacity: 0; transform: translateY(-16px); transition: opacity 300ms cubic-bezier(0.4,0,0.2,1), transform 300ms cubic-bezier(0.4,0,0.2,1); pointer-events: none; }
  .mobile-menu.open { opacity: 1; transform: translateY(0); pointer-events: all; }
  .menu-top { display: flex; align-items: center; justify-content: space-between; height: 60px; min-height: 60px; padding: 0; flex-shrink: 0; }
  .mob-overlay-logo img { height: 20px; width: auto; display: block; }
  .mobile-menu-close { background: none !important; border: none !important; color: #fff !important; font-size: 22px !important; cursor: pointer; padding: 0; line-height: 1; width: auto !important; height: auto !important; border-radius: 0 !important; }
  .menu-center { flex: unset; flex-direction: column; justify-content: flex-start; align-items: stretch; gap: 0; }
  .mobile-menu-link { display: block !important; padding: 18px 0 !important; font-size: 17px !important; color: rgba(255,255,255,0.75); border-bottom: 0.5px solid rgba(255,255,255,0.08); text-align: left; }
  .menu-center .mobile-menu-link:first-child { margin-top: 8px; }
  .menu-bottom { padding: 0; margin-top: auto; justify-content: stretch; }
  .mobile-menu-cta { display: flex !important; width: 100% !important; max-width: 100% !important; padding: 16px !important; border-radius: 12px !important; background: #fff !important; color: #0e0e0e !important; font-size: 15px !important; font-weight: 500 !important; justify-content: center; }
}

/* ── FIXED NAV: no backdrop blur on touch devices ──────────────────────────
   nav is position:fixed, so backdrop-filter forces the compositor to re-sample
   and re-blur the region behind it on every scroll frame — and on this site
   that region is the animating starfield. It is the most expensive thing about
   scrolling on a phone.

   It also buys almost nothing here: both nav backgrounds are already 90–95%
   opaque, so only 5–10% of the backdrop is visible to be frosted at all.
   Dropping the blur on touch and closing that remaining alpha is visually a
   wash. Pointer devices keep the effect. */
@media (hover: none) {
  nav,
  .nav-inner {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  .nav-inner { background: rgba(18,18,18,0.94); }
}
@media (hover: none) and (max-width: 767px) {
  nav { background: rgba(14,14,14,0.97); }
}

/* ─── SHARED ─────────────────────────────────────────── */
.container { max-width: 1440px; margin: 0 auto; padding: 0 80px; width: 100%; }
/* Decorative glow. Was a solid #2563eb circle under filter: blur(160px) — a
   blur that wide forces a multi-pass gaussian over a ~3x oversized offscreen
   surface on every repaint. A blurred solid disc is just a radial alpha ramp,
   so these stops reproduce it at zero paint cost. --glow-peak is the centre
   coverage the disc actually reaches at this radius/sigma, and --glow-k scales
   the box out to the radius+3sigma the blur used to bleed into. Mirrored from
   the DECORATIVE GLOWS block in assets/site.css. */
.glow-circle {
  position: absolute;
  border-radius: 50%;
  --glow-rgb: 37, 99, 235;
  --glow-peak: 0.85;
  --glow-k: 2.5;
  background: radial-gradient(circle closest-side,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 1))      0%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.984))  6.25%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.936))  12.5%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.858))  18.75%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.754))  25%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.632))  31.25%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.501))  37.5%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.374))  43.75%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.262))  50%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.171))  56.25%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.103))  62.5%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.058))  68.75%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.030))  75%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.014))  81.25%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.006))  87.5%,
    rgba(var(--glow-rgb), calc(var(--glow-peak) * 0.003))  93.75%,
    rgba(var(--glow-rgb), 0)                               100%);
  transform: scale(var(--glow-k));
  opacity: 0.18;
  pointer-events: none;
  z-index: 0;
}
.glow-c { width: 600px; height: 600px; top: 50%; left: 50%; opacity: 0.15;
          --glow-peak: 0.828; --glow-k: 2.60; /* R=300, sigma=160 */
          transform: translate(-50%,-50%) scale(var(--glow-k)); }
.reveal { opacity: 0; transform: translateY(28px); transition: opacity .7s cubic-bezier(.16,1,.3,1), transform .7s cubic-bezier(.16,1,.3,1); }
.reveal.visible { opacity: 1; transform: translateY(0); }

/* ─── PAGE HEADER ────────────────────────────────────── */
.projects-hero { padding: 160px 0 0; position: relative; }
.projects-hero > .container { position: relative; z-index: 1; }
.projects-page-title { font-family: 'Satoshi', 'Inter', sans-serif; font-weight: 600; font-size: 60px; letter-spacing: -1.2px; line-height: 1.1; color: #fff; text-align: center; margin-bottom: 16px; }
.projects-page-title .accent { background: linear-gradient(to right, #2563eb, #3b82f6); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }
.projects-page-sub { font-size: 18px; color: #d4d4d8; line-height: 29.25px; text-align: center; max-width: 560px; margin: 0 auto; }

/* ─── WORK SECTION ───────────────────────────────────── */
.work-section { background: transparent; padding: 64px 0 96px; position: relative; overflow: hidden; }
.work-section > *:not(.glow-circle) { position: relative; z-index: 1; }

/* Card shell (shared with portfolio bento cards) */
.bento-card { background: #1a1a1a; border: 1px solid rgba(255,255,255,0.05); border-radius: 24px; padding: 17px; display: flex; flex-direction: column; gap: 24px; text-decoration: none; transition: border-color .3s; overflow: hidden; }
.bento-card:hover { border-color: rgba(59,130,246,0.2); }

/* Section CTA bar */
.section-cta-bar { text-align: center; margin-top: 56px; }
.section-cta-bar .urgency-line { font-size: 12px; color: rgba(255,255,255,0.35); margin-top: 20px; letter-spacing: .04em; }

/* ─── FOOTER ─────────────────────────────────────────── */
.footer-section { position: relative; padding: 96px 0 0; overflow: hidden; }
.footer-top { border-bottom: 1px solid rgba(38,38,38,0.6); padding-bottom: 40px; margin-bottom: 48px; display: flex; align-items: center; justify-content: space-between; position: relative; }
.footer-mid { display: flex; align-items: center; justify-content: space-between; padding: 0 0 40px; }
.footer-socials { display: flex; gap: 8px; }
.footer-social { color: #fff; text-decoration: none; transition: color .2s; }
.footer-social:hover { color: var(--blue); }
.footer-bottom { border-top: 1px solid rgba(38,38,38,.6); padding: 24px 0 32px; display: flex; align-items: center; justify-content: space-between; }
.footer-copy { font-size: 16px; color: var(--muted2); }
.footer-legal { display: flex; gap: 24px; }
.footer-legal a { font-size: 16px; color: var(--muted2); text-decoration: none; transition: color .2s; }
.footer-legal a:hover { color: #fff; }
/* ── FOOTER: 5-column grid ──
   Brand / Services / Studio. Colours and type all
   come from the existing tokens — nothing new is introduced here. */
.footer-grid {
  display: grid;
  grid-template-columns: 1.5fr 1.2fr 1fr;
  gap: 32px;
  padding: 0 0 48px;
}
.footer-brand-tagline {
  font-size: 15px; color: var(--muted); line-height: 1.6;
  max-width: 300px; margin: 18px 0 22px;
}
/* Column headers carry more weight than the links beneath them, so the
   columns read as structure at a glance. Sizes stay on the existing
   13/14/15/16 scale. */
.footer-col-title {
  font-size: 14px; font-weight: 700; letter-spacing: .12em;
  text-transform: uppercase; color: #fff;
  margin-bottom: 26px;
}
.footer-col-links { display: flex; flex-direction: column; gap: 10px; }
.footer-col-links a {
  font-size: 15px; color: var(--muted); text-decoration: none;
  transition: color .2s;
}
.footer-col-links a:hover { color: #fff; }
/* Cities are de-emphasised (smaller + dimmer than Services/Contact) and
   reflowed into two columns, so this column stops towering over its
   neighbours. Order matters: these override .footer-col-links above. */
.footer-col-links--cities {
  display: grid; grid-template-columns: 1fr 1fr; gap: 10px 16px;
}
.footer-col-links--cities a { font-size: 14px; color: var(--muted2); }
.footer-col-links--cities a:hover { color: #fff; }
/* Contact column: site navigation split off from the contact methods
   above it by a hairline, reusing the .footer-bottom border value. */
.footer-col-nav {
  margin-top: 18px; padding-top: 18px;
  border-top: 1px solid rgba(38,38,38,.4);
}
/* Brand-column CTA. The button itself is .faq-cta (the site's existing
   WhatsApp button) — this only positions it. */
.footer-cta-wrap { margin-top: 22px; }
/* Small rounded icon buttons — same visual language as .social-link above. */
.footer-social-btn {
  width: 38px; height: 38px; border-radius: 9999px;
  border: 1px solid #262626;
  display: inline-flex; align-items: center; justify-content: center;
  color: var(--muted); text-decoration: none;
  transition: border-color .2s, color .2s;
}
.footer-social-btn:hover { border-color: var(--blue); color: var(--blue); }
html[dir="rtl"] .footer-grid { direction: rtl; }
@media (max-width: 900px) {
  .footer-grid { grid-template-columns: 1fr 1fr; gap: 36px 24px; }
}
@media (max-width: 560px) {
  .footer-grid { grid-template-columns: 1fr; gap: 32px; padding-bottom: 36px; }
  .footer-brand-tagline { max-width: none; }
}


/* ── WA FLOAT ── */
.wa-float { position: fixed; bottom: 28px; right: 28px; z-index: 999; display: flex; align-items: center; gap: 10px; text-decoration: none; animation: waPop .5s cubic-bezier(.16,1,.3,1) 1.5s both; }
@keyframes waPop { from { opacity:0; transform:scale(.7) translateY(20px); } to { opacity:1; transform:scale(1) translateY(0); } }
.wa-float-btn { width: 56px; height: 56px; border-radius: 50%; background: #25D366; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 24px rgba(37,211,102,0.45), 0 0 0 0 rgba(37,211,102,0.4); animation: waPulse 2.5s ease-in-out 2s infinite; transition: transform .2s; flex-shrink: 0; }
.wa-float-btn:hover { transform: scale(1.08); }
@keyframes waPulse { 0%,100% { box-shadow: 0 4px 24px rgba(37,211,102,0.45), 0 0 0 0 rgba(37,211,102,0.4); } 50% { box-shadow: 0 4px 24px rgba(37,211,102,0.45), 0 0 0 12px rgba(37,211,102,0); } }
.wa-float-btn svg { width: 30px; height: 30px; }
.wa-float-label { background: #111; color: #fff; font-size: 13px; font-weight: 500; padding: 8px 14px; border-radius: 8px; white-space: nowrap; border: 1px solid rgba(255,255,255,0.1); box-shadow: 0 4px 16px rgba(0,0,0,0.4); opacity: 0; transform: translateX(8px); transition: opacity .25s, transform .25s; pointer-events: none; }
.wa-float:hover .wa-float-label { opacity: 1; transform: translateX(0); }

/* ─── STARFIELD CANVAS ────────────────────────────────── */
#global-starfield { position: fixed; inset: 0; width: 100%; height: 100%; z-index: -1; pointer-events: none; display: block; }

/* ─── SHARED EDITORIAL BITS ──────────────────────────── */
.eyebrow { display: inline-flex; align-items: center; gap: 9px; font-size: 11px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: #7fb0ff; border: 1px solid rgba(59,130,246,0.28); background: rgba(59,130,246,0.08); padding: 8px 16px; border-radius: 9999px; margin-bottom: 22px; }
.eyebrow::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--blue); box-shadow: 0 0 10px rgba(59,130,246,0.9); flex-shrink: 0; }
/* date · lecture, separated by hairline dots rather than punctuation */
.meta-row { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--muted2); flex-wrap: wrap; }
.meta-dot { width: 3px; height: 3px; border-radius: 50%; background: currentColor; opacity: .55; flex-shrink: 0; }

/* ─── BLOG LISTING ───────────────────────────────────── */
.blog-hero-inner { text-align: center; }
.blog-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; width: 100%; }

/* Lead article: editorial split card, image left, copy right */
.blog-featured { position: relative; display: grid; grid-template-columns: 1.05fr 1fr; align-items: stretch; background: linear-gradient(155deg, #17181c 0%, #101115 60%); border: 1px solid rgba(255,255,255,0.07); border-radius: 28px; overflow: hidden; text-decoration: none; margin-bottom: 22px; transition: border-color .35s, transform .35s cubic-bezier(.16,1,.3,1), box-shadow .35s; }
.blog-featured::after { content: ''; position: absolute; inset: 0; background: linear-gradient(120deg, rgba(59,130,246,0.12), transparent 48%); opacity: 0; transition: opacity .35s; pointer-events: none; }
.blog-featured:hover { border-color: rgba(59,130,246,0.32); transform: translateY(-3px); box-shadow: 0 22px 54px rgba(0,0,0,0.5); }
.blog-featured:hover::after { opacity: 1; }
.blog-featured-media { position: relative; min-height: 340px; overflow: hidden; background: radial-gradient(circle at 25% 20%, rgba(59,130,246,0.30), transparent 55%), radial-gradient(circle at 85% 90%, rgba(37,99,235,0.22), transparent 60%), #10131c; }
.blog-featured-media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .7s cubic-bezier(.16,1,.3,1); }
.blog-featured:hover .blog-featured-media img { transform: scale(1.045); }
/* Feathers the photo into the copy panel so the split reads as one surface */
.blog-featured-media::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, rgba(16,17,21,0) 62%, rgba(16,17,21,0.9) 100%); }
.blog-badge { position: absolute; top: 20px; left: 20px; z-index: 2; font-size: 11px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #fff; background: rgba(37,99,235,0.94); padding: 8px 15px; border-radius: 9999px; box-shadow: 0 6px 20px rgba(37,99,235,0.42); }
.blog-featured-body { position: relative; z-index: 1; padding: 46px 46px 42px; display: flex; flex-direction: column; justify-content: center; gap: 18px; }
.blog-featured-title { font-family: 'Satoshi', 'Inter', sans-serif; font-weight: 600; font-size: clamp(24px, 2.3vw, 34px); color: #fff; letter-spacing: -0.9px; line-height: 1.2; }
.blog-featured-excerpt { font-size: 16px; color: var(--muted); line-height: 1.75; }

/* Card */
.blog-card { position: relative; padding: 14px; gap: 0; justify-content: flex-start; align-self: stretch; background: linear-gradient(180deg, #161719, #111214); border: 1px solid rgba(255,255,255,0.06); border-radius: 24px; transition: border-color .35s, transform .35s cubic-bezier(.16,1,.3,1), box-shadow .35s; }
.blog-card:hover { border-color: rgba(59,130,246,0.30); transform: translateY(-5px); box-shadow: 0 18px 44px rgba(0,0,0,0.46); }
.blog-thumb { height: 190px; border-radius: 16px; position: relative; overflow: hidden; flex-shrink: 0; margin-bottom: 20px; background: radial-gradient(circle at 25% 20%, rgba(59,130,246,0.30), transparent 55%), radial-gradient(circle at 85% 90%, rgba(37,99,235,0.22), transparent 60%), #10131c; display: flex; align-items: center; justify-content: center; }
.blog-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .6s cubic-bezier(.16,1,.3,1); }
.blog-card:hover .blog-thumb img { transform: scale(1.06); }
.blog-thumb::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(6,6,7,0) 58%, rgba(6,6,7,0.5) 100%); pointer-events: none; }
.blog-body { padding: 0 10px 10px; display: flex; flex-direction: column; gap: 14px; flex: 1; }
.blog-pill { align-self: flex-start; font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--muted2); border: 1px solid rgba(255,255,255,0.1); padding: 8px 16px; border-radius: 9999px; white-space: nowrap; }
.blog-card-title { font-family: 'Satoshi', 'Inter', sans-serif; font-weight: 600; font-size: 21px; color: #fff; letter-spacing: -0.5px; line-height: 1.3; }
.blog-excerpt { font-size: 15px; color: var(--muted); line-height: 1.7; }
.blog-card-foot { display: flex; align-items: center; justify-content: space-between; margin-top: auto; padding-top: 16px; gap: 12px; border-top: 1px solid rgba(255,255,255,0.05); }
.blog-date { font-size: 13px; color: var(--muted2); }
.blog-read { font-size: 14px; font-weight: 600; color: var(--blue); display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; transition: gap .25s cubic-bezier(.16,1,.3,1); }
.blog-card:hover .blog-read, .blog-featured:hover .blog-read { gap: 11px; }

/* Empty state */
.blog-empty { text-align: center; max-width: 520px; margin: 40px auto 0; color: var(--muted); font-size: 17px; line-height: 1.7; }

/* ─── ARTICLE (post page) ─────────────────────────────── */
/* Fixed 3px scroll indicator. Sits above the nav (z 100) but below the mobile
   drawer (z 999) so an open menu is never underlined by it. */
.read-progress { position: fixed; top: 0; left: 0; right: 0; height: 3px; z-index: 300; pointer-events: none; background: transparent; }
.read-progress-bar { height: 100%; width: 0; border-radius: 0 3px 3px 0; background: linear-gradient(90deg, #2563eb, #60a5fa); box-shadow: 0 0 12px rgba(59,130,246,0.65); }

.article-crumbs { display: flex; align-items: center; justify-content: center; gap: 9px; font-size: 13px; color: var(--muted2); margin-bottom: 22px; flex-wrap: wrap; }
.article-crumbs a { color: var(--muted2); text-decoration: none; transition: color .2s; }
.article-crumbs a:hover { color: #fff; }
.article-crumbs .sep { opacity: .45; }
.article-crumbs .current { color: var(--muted); }

/* The rail and the text column are centred as one block, so the composition
   stays balanced even though the prose itself is off page-centre. */
.article-shell { display: grid; grid-template-columns: minmax(0, 780px); justify-content: center; }
.article-shell > * { min-width: 0; }
.article-head { text-align: center; margin-bottom: 36px; }
.article-cat-badge { display: inline-flex; align-items: center; font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #7fb0ff; border: 1px solid rgba(59,130,246,0.3); background: rgba(59,130,246,0.10); padding: 8px 16px; border-radius: 9999px; margin-bottom: 22px; }
.article-title { font-family: 'Satoshi', 'Inter', sans-serif; font-weight: 600; font-size: clamp(30px, 5vw, 52px); letter-spacing: -1.2px; line-height: 1.12; color: #fff; max-width: 820px; margin: 0 auto 22px; }
.article-meta { justify-content: center; }
.article-hero-figure { position: relative; margin: 0 0 44px; border-radius: 22px; overflow: hidden; border: 1px solid rgba(255,255,255,0.08); box-shadow: 0 24px 60px rgba(0,0,0,0.5); }
.article-hero-img { width: 100%; display: block; max-height: 460px; object-fit: cover; }

/* Table of contents: sticky rail on wide screens, inline card below that */
.article-toc { margin: 0 0 36px; }
.article-toc-inner { border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.02); border-radius: 18px; padding: 20px 18px; }
.article-toc-title { font-size: 11px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--muted2); margin-bottom: 14px; }
.article-toc a { display: block; font-size: 13.5px; line-height: 1.5; color: var(--muted); text-decoration: none; padding: 7px 0 7px 14px; border-left: 2px solid rgba(255,255,255,0.08); transition: color .2s, border-color .2s; }
.article-toc a:hover { color: #fff; border-left-color: rgba(59,130,246,0.5); }
.article-toc a.active { color: #fff; border-left-color: var(--blue); }
@media (min-width: 1220px) {
  .article-shell { grid-template-columns: 216px minmax(0, 780px); column-gap: 52px; }
  .article-shell > *:not(.article-toc) { grid-column: 2; }
  .article-toc { grid-column: 1; grid-row: 1 / span 20; align-self: start; margin: 0; }
  .article-toc-inner { position: sticky; top: 118px; border: none; background: none; padding: 0; }
}

.article-body { font-size: 17.5px; line-height: 1.85; color: #d0d3d9; }
.article-body > *:first-child { margin-top: 0; }
/* Opening paragraph carries more weight, the way a print standfirst does */
.article-body > p:first-of-type { font-size: 20px; line-height: 1.72; color: #e7e9ed; }
.article-body h2 { font-family: 'Satoshi', 'Inter', sans-serif; font-size: clamp(25px, 3vw, 32px); font-weight: 600; color: #fff; letter-spacing: -0.5px; line-height: 1.25; margin: 56px 0 18px; padding-top: 30px; border-top: 1px solid rgba(255,255,255,0.07); scroll-margin-top: 110px; }
.article-body h3 { font-size: 22px; font-weight: 600; color: #fff; letter-spacing: -0.2px; line-height: 1.35; margin: 36px 0 12px; scroll-margin-top: 110px; }
.article-body p { margin: 0 0 24px; }
.article-body a { color: #7fb0ff; text-decoration: underline; text-decoration-color: rgba(127,176,255,0.4); text-underline-offset: 3px; transition: text-decoration-color .2s, color .2s; }
.article-body a:hover { color: #a8c8ff; text-decoration-color: currentColor; }
.article-body strong { color: #fff; font-weight: 600; }
.article-body blockquote { position: relative; margin: 36px 0; padding: 22px 26px 22px 30px; border-left: 3px solid var(--blue); background: linear-gradient(90deg, rgba(59,130,246,0.09), rgba(59,130,246,0.02)); border-radius: 0 16px 16px 0; color: #e5e5e5; font-size: 18px; font-style: italic; }
.article-body blockquote p:last-child { margin-bottom: 0; }
.article-body img { width: 100%; border-radius: 16px; margin: 32px 0; display: block; border: 1px solid rgba(255,255,255,0.07); }
.article-body ul, .article-body ol { margin: 0 0 24px; }
.article-body ul { list-style: none; padding-left: 4px; }
.article-body ul li { position: relative; padding-left: 24px; }
.article-body ul li::before { content: ''; position: absolute; left: 4px; top: 13px; width: 6px; height: 6px; border-radius: 50%; background: var(--blue); }
.article-body ol { padding-left: 22px; }
.article-body ol li::marker { color: #7fb0ff; font-weight: 600; }
.article-body li { margin-bottom: 12px; }

/* Share + author */
.article-share { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 56px; padding-top: 28px; border-top: 1px solid rgba(255,255,255,0.07); }
.article-share-label { font-size: 13px; color: var(--muted2); margin-right: 4px; }
.share-btn { width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); color: var(--muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; text-decoration: none; transition: color .2s, border-color .2s, background .2s, transform .2s; }
.share-btn:hover { color: #fff; border-color: rgba(59,130,246,0.45); background: rgba(59,130,246,0.14); transform: translateY(-2px); }
.share-copied { font-size: 13px; color: #7fb0ff; opacity: 0; transition: opacity .2s; }
.share-copied.show { opacity: 1; }
.article-author { display: flex; align-items: center; gap: 16px; margin-top: 28px; padding: 20px 22px; border: 1px solid rgba(255,255,255,0.07); border-radius: 20px; background: rgba(255,255,255,0.02); }
.article-author img { width: 48px; height: 48px; border-radius: 50%; flex-shrink: 0; border: 1px solid rgba(255,255,255,0.1); }
.article-author-name { font-size: 15px; font-weight: 600; color: #fff; margin-bottom: 4px; }
.article-author-bio { font-size: 14px; color: var(--muted); line-height: 1.6; }

/* Related */
.related-section { margin-top: 76px; }
.related-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin-bottom: 22px; }
.related-title { font-family: 'Satoshi', 'Inter', sans-serif; font-size: 24px; font-weight: 600; color: #fff; letter-spacing: -0.5px; }
.related-all { font-size: 14px; font-weight: 600; color: var(--blue); text-decoration: none; white-space: nowrap; }
.related-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.related-card { display: flex; flex-direction: column; gap: 12px; padding: 12px; border: 1px solid rgba(255,255,255,0.06); border-radius: 18px; background: linear-gradient(180deg, #161719, #111214); text-decoration: none; transition: border-color .3s, transform .3s cubic-bezier(.16,1,.3,1); }
.related-card:hover { border-color: rgba(59,130,246,0.3); transform: translateY(-4px); }
.related-thumb { height: 110px; border-radius: 12px; overflow: hidden; position: relative; background: radial-gradient(circle at 30% 25%, rgba(59,130,246,0.28), transparent 58%), #10131c; }
.related-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.related-card-title { font-size: 15px; font-weight: 500; color: #fff; line-height: 1.4; padding: 0 4px; }
.related-card-date { font-size: 12px; color: var(--muted2); padding: 0 4px 4px; margin-top: auto; }

/* Article CTA */
.article-cta { margin: 72px 0 0; text-align: center; background: linear-gradient(160deg, #14161a, #101114); border: 1px solid rgba(255,255,255,0.07); border-radius: 26px; padding: 52px 32px; position: relative; overflow: hidden; }
.article-cta h2 { font-family: 'Satoshi', 'Inter', sans-serif; font-size: clamp(24px, 4vw, 34px); font-weight: 600; color: #fff; letter-spacing: -0.6px; line-height: 1.2; margin-bottom: 14px; }
.article-cta p { color: var(--muted); font-size: 16px; line-height: 1.7; max-width: 460px; margin: 0 auto 28px; }
.article-cta p a { color: #fff; text-decoration: underline; text-decoration-color: rgba(59,130,246,0.5); text-underline-offset: 3px; transition: text-decoration-color .2s; }
.article-cta p a:hover { text-decoration-color: var(--blue); }

/* ── RESPONSIVE ── */
@media (max-width: 1100px) { .projects-page-title { font-size: 48px; } }
@media (max-width: 900px) {
  .container { padding: 0 28px; }
  .blog-grid { grid-template-columns: 1fr 1fr; }
  .blog-featured { grid-template-columns: 1fr; }
  .blog-featured-media { min-height: 240px; }
  .blog-featured-media::after { background: linear-gradient(180deg, rgba(16,17,21,0) 55%, rgba(16,17,21,0.85) 100%); }
  .blog-featured-body { padding: 30px 26px 32px; }
  .related-grid { grid-template-columns: 1fr 1fr; }
  .related-grid > *:nth-child(3) { display: none; }
  .footer-top { flex-direction: column; align-items: flex-start; gap: 28px; }
  .footer-mid { flex-direction: column; gap: 20px; }
  .footer-bottom { flex-direction: column; gap: 12px; align-items: flex-start; }
  .projects-page-title { font-size: 40px; }
  .projects-hero { padding: 120px 0 0; }
}
@media (max-width: 700px) {
  .container { padding: 0 20px; }
  .work-section { padding: 48px 0 96px; }
  .blog-grid { grid-template-columns: 1fr; gap: 14px; }
  .blog-card { padding: 14px; }
  .blog-thumb { height: 170px; margin-bottom: 16px; }
  .blog-body { padding: 0 6px 6px; gap: 12px; }
  .blog-card-title { font-size: 19px; }
  .blog-featured { border-radius: 22px; margin-bottom: 14px; }
  .blog-featured-body { padding: 24px 20px 26px; gap: 14px; }
  .blog-featured-excerpt { font-size: 15px; }
  .btn-primary { font-size: 14px; padding: 12px 20px; }
  .projects-page-title { font-size: 30px; line-height: 36px; }
  .projects-page-sub { font-size: 15px; }
  .projects-hero { padding: 88px 0 0; }
  .article-body { font-size: 16.5px; }
  .article-body > p:first-of-type { font-size: 18px; }
  .article-body h2 { font-size: 24px; margin-top: 44px; padding-top: 24px; }
  .article-body h3 { font-size: 19px; }
  .article-hero-figure { border-radius: 16px; margin-bottom: 32px; }
  .article-cta { padding: 36px 22px; border-radius: 20px; }
  .related-grid { grid-template-columns: 1fr; }
  .related-grid > *:nth-child(3) { display: flex; }
  .related-card { flex-direction: row; align-items: center; gap: 14px; }
  .related-thumb { width: 92px; height: 72px; flex-shrink: 0; }
  .related-card-date { display: none; }
  .article-author { flex-direction: column; align-items: flex-start; text-align: left; }
  .wa-float { bottom: 20px; right: 20px; }
  .wa-float-label { display: none; }
  .wa-float-btn { width: 52px; height: 52px; }
  .footer-bottom { flex-direction: column; gap: 8px; }
  .section-cta-bar { margin-top: 48px; }
}
`;

const gtmHead = (R) => `<script src="${R}assets/gtm-init.js" defer></script>`;

const fontsHead = (R) => `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://api.fontshare.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet" media="print" data-async-font>
<link href="https://api.fontshare.com/v2/css?f[]=satoshi@700&display=swap" rel="stylesheet" media="print" data-async-font>
<noscript>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <link href="https://api.fontshare.com/v2/css?f[]=satoshi@700&display=swap" rel="stylesheet">
</noscript>
<script defer src="${R}assets/fonts.js"></script>`;

const favicons = (R) => `
<link rel="icon" type="image/png" sizes="192x192" href="${R}favicon-192.png">
<link rel="icon" type="image/png" sizes="512x512" href="${R}favicon-512.png">
<link rel="apple-touch-icon" href="${R}apple-touch-icon.png">
<link rel="shortcut icon" href="${R}favicon-192.png">
<meta name="theme-color" content="#060607">`;

/* Resolves the colour theme before first paint. Render-blocking on purpose:
   deferring it would let the dark palette paint once and then snap to light. */
const themeHead = (R) => `
<script src="${R}assets/theme-init.js"></script>`;

/* Light mode. Every rule is scoped to html[data-theme="light"], so the dark
   theme is untouched. Linked after the inline shell CSS it overrides. */
const themeCss = (R) => `
<link rel="stylesheet" href="${R}assets/theme.css">`;

const THEME_ICONS = `
      <svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
      <svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;

/* logo.png is tuned for the dark background, logo-black.png for light; only
   one is ever visible (see the swap rules in assets/theme.css). */
const logoImgs = (R, attrs) =>
  `<img src="${R}logo.png" ${attrs} class="logo-img-dark"><img src="${R}logo-black.png" ${attrs} class="logo-img-light">`;

const navHtml = (R) => `
<nav>
  <div class="nav-inner">
    <a href="/" class="logo">${logoImgs(R, 'alt="Louiss Web Studio" style="height:32px;width:auto;display:block;"')}</a>
    <div class="nav-links">
      <a href="/projects" class="nav-link">Projets</a>
      <a href="/faq" class="nav-link">FAQ</a>
      <a href="/contact" class="nav-link">Contact</a>
    </div>
    <div class="nav-right">
      <button type="button" class="theme-toggle" id="themeToggle" aria-pressed="true" aria-label="Passer en mode clair">${THEME_ICONS}
      </button>
      <button class="hamburger-btn" id="hamburgerBtn" aria-label="Ouvrir le menu" aria-expanded="false">
        <span class="hamburger-bar"></span><span class="hamburger-bar"></span><span class="hamburger-bar"></span>
      </button>
      <a href="/contact" class="btn-primary">Réserver un Appel</a>
    </div>
  </div>
</nav>

<div class="mobile-menu-overlay" id="mobileMenuOverlay"></div>
<div class="mobile-menu" id="mobileMenu" role="dialog" aria-label="Navigation">
  <div class="menu-top">
    <a href="/" class="mob-overlay-logo" aria-label="Accueil">${logoImgs(R, 'alt="Logo" height="20" width="auto"')}</a>
    <button class="mobile-menu-close" id="mobileMenuClose" aria-label="Fermer le menu">&#x2715;</button>
  </div>
  <div class="menu-center">
    <a href="/projects" class="mobile-menu-link">Projets</a>
    <a href="/faq" class="mobile-menu-link">FAQ</a>
    <a href="/contact" class="mobile-menu-link">Contact</a>
  </div>
  <div class="theme-toggle-row">
    <span class="theme-toggle-label">Mode sombre</span>
    <button type="button" class="theme-toggle theme-toggle-mobile" id="themeToggleMobile" aria-pressed="true" aria-label="Passer en mode clair">${THEME_ICONS}
    </button>
  </div>
  <div class="menu-bottom">
    <a href="/contact#cal-embed" class="mobile-menu-cta">Démarrer un Projet</a>
  </div>
</div>`;

const footerHtml = (R) => `
<footer class="footer-section">
  <div class="glow-circle glow-c" style="opacity:0.13; width:800px; height:800px; --glow-peak:0.865; --glow-k:2.50;"></div>
  <div class="container">
    <div class="footer-top reveal" style="padding-bottom:48px; border-bottom:1px solid rgba(38,38,38,0.6); margin-bottom:48px;">
      <div class="footer-cta-h" style="font-family:'Satoshi','Inter',sans-serif; font-size:clamp(36px,6.5vw,72px); font-weight:700; letter-spacing:-0.033em; line-height:1.333;">Prêt à lancer votre projet ?</div>
      <div style="display:flex; gap:8px; align-items:center;">
        <a href="/contact#cal-embed" class="btn-primary">Nous Contacter</a>
      </div>
    </div>
    <div class="footer-grid reveal">
      <div class="footer-col">
        <a href="/" class="logo">${logoImgs(R, 'alt="Louiss Web Studio" style="height:32px;width:auto;display:block;"')}</a>
        <p class="footer-brand-tagline">Des sites web premium qui travaillent pour vous, pendant que vous gérez votre entreprise.</p>
        <p style="font-size:13px; font-weight:600; color:var(--muted); margin:-10px 0 20px;">50+ projets livrés à travers le Maroc</p>
        <div class="footer-socials" style="display:flex; gap:10px; margin-bottom:20px;">
          <a href="https://dribbble.com/kuro3245" class="footer-social-btn" aria-label="Dribbble" target="_blank" rel="noopener">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm6.605 4.61a8.502 8.502 0 011.93 5.314c-.281-.054-3.101-.629-5.943-.271-.065-.141-.12-.293-.184-.445a25.416 25.416 0 00-.564-1.236c3.145-1.28 4.577-3.124 4.761-3.362zM12 3.475c2.17 0 4.154.813 5.662 2.148-.152.216-1.443 1.941-4.48 3.08-1.399-2.57-2.95-4.675-3.189-5A8.687 8.687 0 0112 3.475zm-3.633.803a53.896 53.896 0 013.167 4.935c-3.992 1.063-7.517 1.04-7.896 1.04a8.581 8.581 0 014.729-5.975zM3.453 12.01v-.26c.37.01 4.512.065 8.775-1.215.25.477.477.965.694 1.453-.109.033-.228.065-.336.098-4.404 1.42-6.747 5.303-6.942 5.629a8.522 8.522 0 01-2.19-5.705zM12 20.547a8.482 8.482 0 01-5.239-1.8c.152-.315 1.888-3.656 6.703-5.337.022-.01.033-.01.054-.022a35.318 35.318 0 011.823 6.475 8.4 8.4 0 01-3.341.684zm4.761-1.465c-.086-.52-.542-3.015-1.659-6.084 2.679-.423 5.022.271 5.314.369a8.468 8.468 0 01-3.655 5.715z"/></svg>
          </a>
          <a href="https://www.instagram.com/louiss.webstudio/" class="footer-social-btn" aria-label="Instagram" target="_blank" rel="noopener">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="5"/><circle cx="17.5" cy="6.5" r="1.2" fill="currentColor" stroke="none"/></svg>
          </a>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; font-size:14px; color:var(--muted);">
          <a href="tel:+212716490397" style="color:inherit; text-decoration:none;">+212 7 16 49 03 97</a>
          <a href="mailto:louiss.webstudio@gmail.com" style="color:inherit; text-decoration:none;">louiss.webstudio@gmail.com</a>
          <span>Tanger, Maroc</span>
        </div>
      </div>

      <div class="footer-col">
        <a href="/services" class="footer-col-title" style="display:block; color:inherit; text-decoration:none;">Services</a>
        <div class="footer-col-links">
          <a href="/creation-site-web-maroc">Création site web Maroc</a>
          <a href="/refonte-site-web-maroc">Refonte de Site Web</a>
          <a href="/developpement-web-sur-mesure-maroc">Développement Sur-Mesure</a>
          <a href="/creation-site-e-commerce-maroc">Création site e-commerce Maroc</a>
          <a href="/creation-site-vitrine-maroc">Création site vitrine Maroc</a>
          <a href="/referencement-seo-geo-maroc">Référencement SEO &amp; GEO</a>
        </div>
      </div>

<div class="footer-col">
        <div class="footer-col-title">Studio</div>
        <div class="footer-col-links">
          <a href="/projects">Projets</a>
          <a href="/tarifs">Packages</a>
          <a href="/blog/">Blog</a>
          <a href="/faq">FAQ</a>
          <a href="/contact">Contact</a>
        </div>
      </div>
    </div>

    <div class="footer-bottom reveal" style="display:flex; align-items:center; justify-content:space-between; padding-top:24px; border-top:1px solid rgba(38,38,38,0.4); flex-wrap:wrap; gap:12px;">
      <p class="footer-copy">© 2026 Louiss Web Studio. Tous droits réservés.</p>
      <div class="footer-legal" style="display:flex; gap:24px;">
        <a href="/privacy">Politique de Confidentialité</a>
        <a href="/terms">Conditions d'Utilisation</a>
        <a href="/sitemap">Sitemap</a>
      </div>
    </div>
  </div>
</footer>`;

const waFloat = () => `
<a href="https://wa.me/212716490397?text=${encodeURIComponent('Bonjour, je souhaite démarrer un projet.')}" class="wa-float" target="_blank" rel="noopener" aria-label="Discuter sur WhatsApp">
  <span class="wa-float-label">Devis Gratuit</span>
  <div class="wa-float-btn">
    <svg viewBox="0 0 24 24" fill="white"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.114.553 4.1 1.519 5.832L0 24l6.335-1.493A11.94 11.94 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-5.002-1.37l-.359-.214-3.72.876.893-3.619-.234-.372A9.818 9.818 0 1112 21.818z"/></svg>
  </div>
</a>`;

const pageScripts = (R) => `
<script>
/* Scroll reveal */
(function(){
  var obs = new IntersectionObserver(function(entries){
    entries.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add('visible'); obs.unobserve(e.target); } });
  }, { threshold: 0.07 });
  document.querySelectorAll('.reveal').forEach(function(el){ obs.observe(el); });
})();
/* Mobile menu */
(function(){
  var b = document.getElementById('hamburgerBtn'), m = document.getElementById('mobileMenu'),
      c = document.getElementById('mobileMenuClose'), o = document.getElementById('mobileMenuOverlay');
  function open(){ m.classList.add('open'); if(o) o.classList.add('open'); b.classList.add('open'); b.setAttribute('aria-expanded','true'); document.body.classList.add('menu-open'); }
  function close(){ m.classList.remove('open'); if(o) o.classList.remove('open'); b.classList.remove('open'); b.setAttribute('aria-expanded','false'); document.body.classList.remove('menu-open'); }
  if(b) b.addEventListener('click', function(){ m.classList.contains('open') ? close() : open(); });
  if(c) c.addEventListener('click', close);
  if(o) o.addEventListener('click', close);
  document.querySelectorAll('.mobile-menu-link').forEach(function(l){ l.addEventListener('click', close); });
})();
</script>
<script defer src="${R}assets/starfield.js"></script>`;

/* Article-only behaviour: reading progress, contents highlighting, copy link.
   All three read layout, so they share one rAF-throttled scroll listener. */
const articleScripts = () => `
<script>
(function(){
  var body = document.querySelector('.article-body');
  var bar = document.getElementById('readProgress');
  var links = Array.prototype.slice.call(document.querySelectorAll('.article-toc a'));
  var heads = links.map(function(a){ return document.getElementById(a.getAttribute('href').slice(1)); });
  var active = -1, ticking = false;

  function update(){
    ticking = false;
    if (bar && body) {
      var start = body.offsetTop;
      var span = body.offsetHeight - window.innerHeight * 0.4;
      var pct = span > 0 ? (window.scrollY - start) / span : 0;
      bar.style.width = Math.max(0, Math.min(1, pct)) * 100 + '%';
    }
    if (links.length) {
      var i = -1;
      for (var n = 0; n < heads.length; n++) {
        if (heads[n] && heads[n].getBoundingClientRect().top <= 140) i = n;
      }
      if (i !== active) {
        if (links[active]) links[active].classList.remove('active');
        if (links[i]) links[i].classList.add('active');
        active = i;
      }
    }
  }
  function onScroll(){ if (!ticking) { ticking = true; requestAnimationFrame(update); } }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  update();

  var copy = document.getElementById('copyLink'), msg = document.getElementById('copyMsg');
  if (copy && navigator.clipboard) {
    copy.addEventListener('click', function(){
      navigator.clipboard.writeText(copy.dataset.url).then(function(){
        if (!msg) return;
        msg.classList.add('show');
        setTimeout(function(){ msg.classList.remove('show'); }, 1800);
      });
    });
  } else if (copy) {
    copy.style.display = 'none';
  }
})();
</script>`;

/* ── Page templates ────────────────────────────────────────────────────── */

// date · reading time, shown under every card and at the top of each article
const metaRow = (p, extraClass = '') => {
  const bits = [frDate(p.publishedAt), readingLabel(readingTime(p.body))].filter(Boolean);
  return `<div class="meta-row ${extraClass}">${bits
    .map((b) => `<span>${esc(b)}</span>`)
    .join('<span class="meta-dot"></span>')}</div>`;
};

export function listingPage(posts) {
  const R = '../';
  const [lead, ...rest] = posts;

  const featured = lead
    ? `
    <a href="/blog/${lead.slug}/" class="blog-featured reveal">
      <div class="blog-featured-media">
        <span class="blog-badge">À la une</span>
        ${
          lead.mainImage?.asset
            ? `<img src="${esc(
                urlFor(lead.mainImage).width(1000).height(760).fit('crop').format('webp').quality(75).url()
              )}" alt="${attr(lead.mainImage.alt || lead.title || '')}" width="1000" height="760" fetchpriority="high">`
            : ''
        }
      </div>
      <div class="blog-featured-body">
        ${metaRow(lead)}
        <h2 class="blog-featured-title">${esc(lead.title || '')}</h2>
        <p class="blog-featured-excerpt">${esc(lead.excerpt || '')}</p>
        <span class="blog-read">Lire l'article →</span>
      </div>
    </a>`
    : '';

  const cards = rest
    .map((p) => {
      const href = `/blog/${p.slug}/`;
      const img = p.mainImage?.asset
        ? `<div class="blog-thumb"><img src="${esc(
            urlFor(p.mainImage).width(800).height(500).fit('crop').format('webp').quality(75).url()
          )}" alt="${attr(p.mainImage.alt || p.title || '')}" width="800" height="500" loading="lazy"></div>`
        : `<div class="blog-thumb"></div>`;
      const cat = p.category?.title
        ? `<span class="blog-pill">${esc(p.category.title)}</span>`
        : '';
      return `
    <a href="${href}" class="bento-card blog-card reveal">
      ${img}
      <div class="blog-body">
        ${cat}
        <h2 class="blog-card-title">${esc(p.title || '')}</h2>
        <p class="blog-excerpt">${esc(p.excerpt || '')}</p>
        <div class="blog-card-foot">
          ${metaRow(p)}
          <span class="blog-read">Lire →</span>
        </div>
      </div>
    </a>`;
    })
    .join('\n');

  const grid = posts.length
    ? `${featured}\n    ${rest.length ? `<div class="blog-grid">\n${cards}\n  </div>` : ''}`
    : `<p class="blog-empty">Nos premiers articles arrivent bientôt. Revenez vite pour des conseils pratiques sur la création de sites web au Maroc.</p>`;

  const desc =
    'Conseils pratiques sur la création de sites web pour les petites entreprises au Maroc. Design, SEO, conversion, par Louiss Web Studio à Tanger.';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
${gtmHead(R)}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="index, follow">
<title>Blog Web & SEO Maroc | Louiss Web Studio</title>
<link rel="canonical" href="${SITE}/blog/">
<meta name="description" content="${attr(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Louiss Web Studio">
<meta property="og:url" content="${SITE}/blog/">
<meta property="og:title" content="Blog Web & SEO Maroc | Louiss Web Studio">
<meta property="og:description" content="${attr(desc)}">
<meta property="og:image" content="${LOGO_URL}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Blog Web & SEO Maroc | Louiss Web Studio">
<meta name="twitter:description" content="${attr(desc)}">
<meta name="twitter:image" content="${LOGO_URL}">
${favicons(R)}${themeHead(R)}
${fontsHead(R)}
<style>${SHELL_CSS}</style>${themeCss(R)}
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Blog",
  "name": "Blog Louiss Web Studio",
  "url": "${SITE}/blog/",
  "description": ${JSON.stringify(desc)},
  "publisher": { "@type": "Organization", "name": "${ORG}", "logo": { "@type": "ImageObject", "url": "${LOGO_URL}" } }
}
</script>
</head>
<body>
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-KBCPKSJV" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<canvas id="global-starfield" aria-hidden="true"></canvas>
${navHtml(R)}

<section class="projects-hero">
  <div class="container">
    <div class="blog-hero-inner">
      <span class="eyebrow reveal">Le Journal</span>
      <h1 class="projects-page-title reveal">Le <span class="accent">Blog</span></h1>
      <p class="projects-page-sub reveal">Conseils concrets sur le web, le SEO et la conversion, pour les entreprises au Maroc.</p>
    </div>
  </div>
</section>

<section class="work-section">
  <div class="glow-circle glow-c"></div>
  <div class="container">
    ${grid}
    <div class="section-cta-bar reveal">
      <a href="https://wa.me/212716490397?text=${encodeURIComponent('Bonjour, je souhaite un site web qui attire des clients.')}" class="btn-primary">Démarrer Votre Projet</a>
      <p class="urgency-line">Réponse sous 24h, devis gratuit et sans engagement.</p>
    </div>
  </div>
</section>

${footerHtml(R)}
${waFloat()}
${pageScripts(R)}
<script defer src="${R}assets/theme-toggle.js"></script>
</body>
</html>
`;
}

// Per-post contextual link to the matching commercial page. Only slugs whose
// topic genuinely maps to a service page are listed — posts without a real
// match (dental, restaurants, salons, Instagram) deliberately get nothing.
const RELATED_PAGE = {
  'prix-creation-site-web-maroc': {
    href: '/tarifs',
    label: 'nos packages et tarifs détaillés',
  },
  'creation-site-web-maroc': {
    href: '/services',
    label: 'nos services de création et de développement web',
  },
  'delai-creation-site-web-maroc': {
    href: '/developpement-web-sur-mesure-maroc',
    label: 'comment nous menons un développement web sur-mesure',
  },
  'guide-creation-site-web-maroc': {
    href: '/services',
    label: 'nos services de création et de développement web',
  },
};

const relatedLine = (slug) => {
  const r = RELATED_PAGE[slug];
  return r
    ? `\n      <p>Sur ce sujet, voir aussi : <a href="${r.href}">${r.label}</a>.</p>`
    : '';
};

const SHARE_ICONS = {
  whatsapp:
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0C5.373 0 0 5.373 0 12c0 2.114.553 4.1 1.519 5.832L0 24l6.335-1.493A11.94 11.94 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-5.002-1.37l-.359-.214-3.72.876.893-3.619-.234-.372A9.818 9.818 0 1112 21.818zm5.472-7.436c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/></svg>',
  linkedin:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.98 3.5C4.98 4.88 3.87 6 2.5 6S0 4.88 0 3.5 1.12 1 2.5 1s2.48 1.12 2.48 2.5zM.24 8.02h4.52V24H.24V8.02zM8.34 8.02h4.33v2.18h.06c.6-1.14 2.07-2.34 4.26-2.34 4.56 0 5.4 3 5.4 6.9V24h-4.52v-6.33c0-1.51-.03-3.45-2.1-3.45-2.1 0-2.42 1.64-2.42 3.34V24H8.34V8.02z"/></svg>',
  facebook:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.96h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z"/></svg>',
  link:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>',
};

const shareRow = (url, title) => {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  return `
      <div class="article-share reveal">
        <span class="article-share-label">Partager</span>
        <a class="share-btn" href="https://wa.me/?text=${t}%20${u}" target="_blank" rel="noopener" aria-label="Partager sur WhatsApp">${SHARE_ICONS.whatsapp}</a>
        <a class="share-btn" href="https://www.linkedin.com/sharing/share-offsite/?url=${u}" target="_blank" rel="noopener" aria-label="Partager sur LinkedIn">${SHARE_ICONS.linkedin}</a>
        <a class="share-btn" href="https://www.facebook.com/sharer/sharer.php?u=${u}" target="_blank" rel="noopener" aria-label="Partager sur Facebook">${SHARE_ICONS.facebook}</a>
        <button type="button" class="share-btn" id="copyLink" data-url="${attr(url)}" aria-label="Copier le lien">${SHARE_ICONS.link}</button>
        <span class="share-copied" id="copyMsg" role="status">Lien copié</span>
      </div>`;
};

// Three more posts to read next: same category first when categories are set,
// otherwise the most recent ones.
const relatedPosts = (p, posts) => {
  const others = posts.filter((o) => o.slug !== p.slug);
  const sameCat = p.category?.slug
    ? others.filter((o) => o.category?.slug === p.category.slug)
    : [];
  const picks = [...sameCat, ...others.filter((o) => !sameCat.includes(o))].slice(0, 3);
  if (!picks.length) return '';
  const cards = picks
    .map(
      (o) => `
        <a href="/blog/${o.slug}/" class="related-card">
          <div class="related-thumb">${
            o.mainImage?.asset
              ? `<img src="${esc(
                  urlFor(o.mainImage).width(400).height(280).fit('crop').format('webp').quality(70).url()
                )}" alt="${attr(o.mainImage.alt || o.title || '')}" width="400" height="280" loading="lazy">`
              : ''
          }</div>
          <div class="related-card-title">${esc(o.title || '')}</div>
          <div class="related-card-date">${esc(frDate(o.publishedAt))}</div>
        </a>`
    )
    .join('');
  return `
      <section class="related-section reveal">
        <div class="related-head">
          <h2 class="related-title">À lire ensuite</h2>
          <a href="/blog/" class="related-all">Tous les articles →</a>
        </div>
        <div class="related-grid">${cards}
        </div>
      </section>`;
};

export function postPage(p, posts = []) {
  const R = '../../';
  const url = `${SITE}/blog/${p.slug}/`;
  const title = p.seoTitle || p.title || '';
  const desc = truncateDesc(p.metaDescription || p.excerpt || '');
  const mins = readingTime(p.body);
  const ogImage = p.mainImage?.asset
    ? urlFor(p.mainImage).width(1200).height(630).fit('crop').format('webp').quality(75).url()
    : LOGO_URL;
  const heroImg = p.mainImage?.asset
    ? `<figure class="article-hero-figure reveal"><img class="article-hero-img" src="${esc(
        urlFor(p.mainImage).width(1200).fit('max').format('webp').quality(75).url()
      )}" alt="${attr(p.mainImage.alt || p.title || '')}"${sizeAttrs(p.mainImage, 1200)} fetchpriority="high"></figure>`
    : '';
  const cat = p.category?.title
    ? `<span class="article-cat-badge">${esc(p.category.title)}</span>`
    : mins
      ? `<span class="article-cat-badge">${esc(readingLabel(mins))}</span>`
      : '';
  const rendered = withHeadingIds(renderBody(p.body));
  const bodyHtml = rendered.html;
  // Below three headings a contents list is more chrome than help.
  const toc =
    rendered.toc.length >= 3
      ? `
      <nav class="article-toc reveal" aria-label="Sommaire">
        <div class="article-toc-inner">
          <div class="article-toc-title">Sommaire</div>
          ${rendered.toc
            .map((t) => `<a href="#${t.id}">${esc(t.text)}</a>`)
            .join('\n          ')}
        </div>
      </nav>`
      : '';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: p.title || '',
    description: desc,
    image: [ogImage],
    datePublished: p.publishedAt || undefined,
    dateModified: p._updatedAt || p.publishedAt || undefined,
    author: { '@type': 'Organization', name: ORG, url: SITE },
    publisher: {
      '@type': 'Organization',
      name: ORG,
      logo: { '@type': 'ImageObject', url: LOGO_URL },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    timeRequired: mins ? `PT${mins}M` : undefined,
  };

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog/` },
      { '@type': 'ListItem', position: 3, name: p.title || '', item: url },
    ],
  };

  return `<!DOCTYPE html>
<html lang="fr">
<head>
${gtmHead(R)}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="index, follow">
<title>${esc(title)}</title>
<link rel="canonical" href="${url}">
<meta name="description" content="${attr(desc)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Louiss Web Studio">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${attr(p.title || title)}">
<meta property="og:description" content="${attr(desc)}">
<meta property="og:image" content="${esc(ogImage)}">
<meta property="article:published_time" content="${attr(p.publishedAt || '')}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${attr(p.title || title)}">
<meta name="twitter:description" content="${attr(desc)}">
<meta name="twitter:image" content="${esc(ogImage)}">
${favicons(R)}${themeHead(R)}
${fontsHead(R)}
<style>${SHELL_CSS}</style>${themeCss(R)}
<script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2)}
</script>
<script type="application/ld+json">
${JSON.stringify(breadcrumbLd, null, 2)}
</script>
</head>
<body>
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-KBCPKSJV" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<div class="read-progress" aria-hidden="true"><div class="read-progress-bar" id="readProgress"></div></div>
<canvas id="global-starfield" aria-hidden="true"></canvas>
${navHtml(R)}

<article class="projects-hero">
  <div class="container">
    <div class="article-shell">
      <div class="article-head reveal">
        <nav class="article-crumbs" aria-label="Fil d'Ariane">
          <a href="/">Accueil</a>
          <span class="sep">/</span>
          <a href="/blog/">Blog</a>
          <span class="sep">/</span>
          <span class="current">${esc(p.title || '')}</span>
        </nav>
        ${cat}
        <h1 class="article-title">${esc(p.title || '')}</h1>
        ${metaRow(p, 'article-meta')}
      </div>
      ${heroImg}${toc}
      <div class="article-body reveal">
${bodyHtml}
      </div>
${shareRow(url, p.title || title)}
      <div class="article-author reveal">
        <img src="${R}favicon-192.png" alt="Louiss Web Studio" width="48" height="48">
        <div>
          <div class="article-author-name">Louiss Web Studio</div>
          <p class="article-author-bio">Studio web basé à Tanger. On conçoit des sites rapides et pensés pour convertir, pour des entreprises partout au Maroc.</p>
        </div>
      </div>
${relatedPosts(p, posts)}

      <div class="article-cta reveal">
        <div class="glow-circle glow-c" style="opacity:0.10;"></div>
        <h2>Besoin d'un site web professionnel ?</h2>
        <p>On conçoit des sites rapides, modernes et pensés pour convertir vos visiteurs en clients. Parlons de votre projet.</p>${relatedLine(p.slug)}
        <a href="/contact#cal-embed" class="btn-primary">Nous Contacter</a>
      </div>
    </div>
  </div>
</article>

<div style="height:64px;"></div>
${footerHtml(R)}
${waFloat()}
${pageScripts(R)}
${articleScripts()}
<script defer src="${R}assets/theme-toggle.js"></script>
</body>
</html>
`;
}

/* ── sitemap.xml refresh ───────────────────────────────────────────────── */
const BLOG_START = '  <!-- BLOG:START (generated by scripts/build-blog.js) -->';
const BLOG_END = '  <!-- BLOG:END -->';

async function updateSitemap(posts) {
  const file = path.join(ROOT, 'sitemap.xml');
  let xml = await readFile(file, 'utf8');
  const today = new Date().toISOString().slice(0, 10);

  const entries = [];
  entries.push(
    `  <url>\n    <loc>${SITE}/blog/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
  );
  for (const p of posts) {
    const lastmod = (p._updatedAt || p.publishedAt || today).slice(0, 10);
    entries.push(
      `  <url>\n    <loc>${SITE}/blog/${p.slug}/</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`
    );
  }
  const block = `${BLOG_START}\n${entries.join('\n')}\n${BLOG_END}`;

  const re = new RegExp(
    `[ \\t]*${BLOG_START.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${BLOG_END.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`
  );
  if (re.test(xml)) {
    xml = xml.replace(re, `${block}\n`);
  } else {
    xml = xml.replace('</urlset>', `${block}\n</urlset>`);
  }
  await writeFile(file, xml, 'utf8');
}

/* ── main ──────────────────────────────────────────────────────────────── */
async function main() {
  const query = `*[_type == "post" && defined(slug.current) && defined(publishedAt) && publishedAt <= now()] | order(publishedAt desc){
    _id, _updatedAt, title, "slug": slug.current, excerpt, publishedAt, seoTitle, metaDescription,
    mainImage{..., asset->{_id, metadata{dimensions}}},
    "category": category->{title, "slug": slug.current},
    body[]{..., asset->{_id, metadata{dimensions}}}
  }`;

  let posts = [];
  try {
    posts = await client.fetch(query);
  } catch (err) {
    console.error('✖ Failed to fetch posts from Sanity:', err.message);
    throw err;
  }
  console.log(`→ Fetched ${posts.length} published post(s) from Sanity.`);

  const blogDir = path.join(ROOT, 'blog');
  await mkdir(blogDir, { recursive: true });

  // Listing page
  await writeFile(path.join(blogDir, 'index.html'), listingPage(posts), 'utf8');
  console.log('✓ Wrote blog/index.html');

  // Post pages
  for (const p of posts) {
    if (!p.slug) continue;
    const dir = path.join(blogDir, p.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), postPage(p, posts), 'utf8');
    console.log(`✓ Wrote blog/${p.slug}/index.html`);
  }

  // Sitemap
  await updateSitemap(posts);
  console.log('✓ Updated sitemap.xml');

  console.log('Done.');
}

// Run only when invoked directly (not when imported for testing).
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('build-blog.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
