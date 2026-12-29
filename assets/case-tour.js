/* Full website preview: the captured site moves through a pinned, full-width window as the page scrolls.
   Without JavaScript, or with reduced motion, the window simply scrolls on its own. */
(function () {
  var tours = document.querySelectorAll('[data-tour]');
  if (!tours.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var root = document.documentElement;

  tours.forEach(function (tour) {
    var win = tour.querySelector('.tour-win'), page = tour.querySelector('.tour-page');
    var title = tour.previousElementSibling && tour.previousElementSibling.firstElementChild;
    var column = .9, h = 0, travel = 0, dist = 1, now = 0, goal = 0, ticking = false, near = false;
    tour.classList.add('is-pinned');

    function measure() {
      h = win.clientHeight;
      if (title) column = title.offsetWidth / win.offsetWidth;
      travel = Math.max(0, page.offsetHeight - h);
      /* about two screens of website for each screen scrolled, never more than eight screens in all */
      dist = Math.max(1, Math.min(travel / 2, h * 8));
      tour.style.height = Math.round(h + dist) + 'px';
      read(); now = goal; draw();
    }
    function read() {
      var r = tour.getBoundingClientRect();
      goal = Math.min(1, Math.max(0, -r.top / dist)) * travel;
      var open = Math.min(1, Math.max(0, r.top / (h * .7)));
      /* it arrives as wide as the text column, then opens to the full screen */
      win.style.transform = open ? 'scale(' + (1 - open * (1 - column)).toFixed(4) + ')' : 'none';
      win.style.borderRadius = open ? (open * 28).toFixed(1) + 'px' : '0';
      root.classList.toggle('in-tour', r.top < h * .2 && r.bottom > h * .7);
      return r;
    }
    function load() {
      /* fetch the next parts of the website before they are reached */
      page.querySelectorAll('img[loading="lazy"]').forEach(function (img) {
        if (img.offsetParent && img.offsetTop < now + h * 3) img.loading = 'eager';
      });
    }
    function draw() { page.style.transform = 'translate3d(0,' + (-now).toFixed(1) + 'px,0)'; if (near) load(); }
    function step() {
      now += (goal - now) * .22;
      if (Math.abs(goal - now) < .4) { now = goal; ticking = false; } else requestAnimationFrame(step);
      draw();
    }
    function onScroll() {
      var r = read();
      near = r.top < h * 2.5 && r.bottom > -h;
      if (near && !ticking) { ticking = true; requestAnimationFrame(step); }
    }
    addEventListener('scroll', onScroll, { passive: true });
    new ResizeObserver(measure).observe(win);
    measure(); onScroll();
  });
})();
