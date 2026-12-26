/* booking.js: Cal.com calendar on the homepage (#book).
   Same event and same booking tracking as contact.html. The calendar is heavy,
   so it only loads when the visitor gets close to the section. */
(function () {
  var frame = document.getElementById('bookFrame');
  if (!frame) return;
  var started = false;

  function start() {
    if (started) return;
    started = true;

    // Cal.com's official embed loader
    (function (C, A, L) { var p = function (a, ar) { a.q.push(ar); }; var d = C.document; C.Cal = C.Cal || function () { var cal = C.Cal; var ar = arguments; if (!cal.loaded) { cal.ns = {}; cal.q = cal.q || []; var s = d.head.appendChild(d.createElement('script')); s.onerror = failed; s.src = A; cal.loaded = true; } if (ar[0] === L) { var api = function () { p(api, arguments); }; var namespace = ar[1]; api.q = api.q || []; if (typeof namespace === 'string') { cal.ns[namespace] = cal.ns[namespace] || api; p(cal.ns[namespace], ar); p(cal, [L, ar[1], ar[2]]); } else p(cal, ar); return; } p(cal, ar); }; })(window, 'https://app.cal.com/embed/embed.js', 'init');

    Cal('init', 'home', { origin: 'https://cal.com' });
    var cal = Cal.ns.home;
    cal('inline', {
      elementOrSelector: '#book-cal',
      calLink: 'louiss-webstudio/15-min-meeting',
      layout: 'month_view',
      config: { layout: 'month_view', theme: 'light' }
    });
    cal('ui', {
      theme: 'light',
      styles: { branding: { brandColor: '#2f5fe3' } },
      hideEventTypeDetails: false,
      layout: 'month_view'
    });
    cal('on', { action: 'linkReady', callback: function () {
      frame.classList.remove('is-failed');
      frame.classList.add('is-ready');
    } });
    cal('on', { action: 'linkFailed', callback: failed });
    // Conversion signal for GTM, without any visitor details.
    cal('on', { action: 'bookingSuccessful', callback: function () {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ event: 'cal_booking', lead_method: 'cal_booking' });
    } });
    // Slow or blocked: offer the direct link instead of loading forever.
    setTimeout(failed, 15000);
  }

  function failed() {
    if (!frame.classList.contains('is-ready')) frame.classList.add('is-failed');
  }

  if (!('IntersectionObserver' in window)) { start(); return; }
  var io = new IntersectionObserver(function (entries) {
    if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); start(); }
  }, { rootMargin: '800px 0px' });
  io.observe(frame);
})();
