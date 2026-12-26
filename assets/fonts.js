// Non-render-blocking stylesheet loading (shared by every page).
//
// Each async stylesheet (fonts, and on index.html the full site.css behind
// site-critical.css) is declared in the HTML as:
//     <link rel="stylesheet" href="…" media="print" data-async-font>
//     <link rel="stylesheet" href="…" media="print" data-async-css>
// A stylesheet whose media query doesn't match (print, on screen) is fetched by
// the browser's preload scanner at low priority WITHOUT blocking first paint.
// This script then flips media to "all" once the sheet has loaded, so the font
// applies as soon as it's ready. All font stylesheets already use
// `display=swap`, so text shows immediately in the fallback face and swaps in
// when the web font arrives — no invisible-text flash.
//
// Doing the media swap here (rather than an inline `onload=` handler) keeps it
// compatible with the strict, no-'unsafe-inline' CSP on the home page. A
// <noscript> block in each page keeps fonts working when JS is disabled.
(function () {
  var V2_FONTS_HREF = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&family=Geist:wght@400;500;600&family=DM+Mono:wght@500&display=swap';
  if (
    !document.querySelector('link[href*="family=Archivo"]') ||
    !document.querySelector('link[href*="family=Geist"]') ||
    !document.querySelector('link[href*="family=DM+Mono"]')
  ) {
    var fl = document.createElement('link');
    fl.rel = 'stylesheet';
    fl.href = V2_FONTS_HREF;
    document.head.appendChild(fl);
  }
  function activate(link) { link.media = 'all'; }
  var links = document.querySelectorAll('link[data-async-font], link[data-async-css]');
  for (var i = 0; i < links.length; i++) {
    var link = links[i];
    if (link.sheet) {
      activate(link); // already finished loading before this script ran
    } else {
      link.addEventListener('load', (function (l) {
        return function () { activate(l); };
      })(link));
    }
  }
})();
