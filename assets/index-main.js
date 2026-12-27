  // ── Hamburger / Mobile menu ──
  const hamburgerBtn      = document.getElementById('hamburgerBtn');
  const mobileMenu        = document.getElementById('mobileMenu');
  const mobileClose       = document.getElementById('mobileMenuClose');
  const mobileMenuOverlay = document.getElementById('mobileMenuOverlay');

  function openMobileMenu() {
    mobileMenu.classList.add('open');
    mobileMenuOverlay.classList.add('open');
    hamburgerBtn.classList.add('open');
    hamburgerBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
  }
  function closeMobileMenu() {
    mobileMenu.classList.remove('open');
    mobileMenuOverlay.classList.remove('open');
    hamburgerBtn.classList.remove('open');
    hamburgerBtn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }
  if (hamburgerBtn) hamburgerBtn.addEventListener('click', () => {
    mobileMenu.classList.contains('open') ? closeMobileMenu() : openMobileMenu();
  });
  if (mobileClose) mobileClose.addEventListener('click', closeMobileMenu);
  if (mobileMenuOverlay) mobileMenuOverlay.addEventListener('click', closeMobileMenu);

  // Close on any menu link tap
  document.querySelectorAll('.mobile-menu-link, .mobile-menu-cta').forEach(el => {
    el.addEventListener('click', closeMobileMenu);
  });

  // Single page — no redirect
  document.querySelectorAll('a[href^="#"]').forEach(a => {
    a.addEventListener('click', e => {
      const t = document.querySelector(a.getAttribute('href'));
      if (t) { e.preventDefault(); t.scrollIntoView({ behavior: 'smooth' }); }
    });
  });

  // Scroll reveal
  const revealEls = document.querySelectorAll('.reveal');
  const revealObs = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        e.target.classList.add('visible');
        revealObs.unobserve(e.target);
      }
    });
  }, { threshold: 0.05 });
  revealEls.forEach(el => revealObs.observe(el));

  // ── Cursor-driven border-glow: track cursor angle + edge proximity ──
  // Reusable across pricing, testimonial and project (bento) cards. Idempotent
  // and auto-injects the .edge-light layer so dynamically rendered cards work too.
  window.initGlowCards = function () {
    document.querySelectorAll('.glow-card').forEach(card => {
      if (card.dataset.glowInit) return;
      card.dataset.glowInit = '1';

      // ensure the outer glow layer exists
      if (!card.querySelector(':scope > .edge-light')) {
        const el = document.createElement('span');
        el.className = 'edge-light';
        el.setAttribute('aria-hidden', 'true');
        card.prepend(el);
      }

      card.addEventListener('pointermove', e => {
        const rect = card.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const dx = (e.clientX - rect.left) - cx;
        const dy = (e.clientY - rect.top) - cy;

        // how close the pointer is to the nearest edge (0 center → 1 edge)
        let kx = dx !== 0 ? cx / Math.abs(dx) : Infinity;
        let ky = dy !== 0 ? cy / Math.abs(dy) : Infinity;
        const edge = Math.min(Math.max(1 / Math.min(kx, ky), 0), 1);

        // angle from the card center to the pointer
        let angle = 0;
        if (dx !== 0 || dy !== 0) {
          angle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
          if (angle < 0) angle += 360;
        }

        card.style.setProperty('--edge-proximity', (edge * 100).toFixed(3));
        card.style.setProperty('--cursor-angle', angle.toFixed(3) + 'deg');
      });
    });
  };
  window.initGlowCards();

  // Stagger sibling reveals
  document.querySelectorAll('.bento-grid, .testimonial-grid, .services-list, .process-steps').forEach(parent => {
    Array.from(parent.children).forEach((child, i) => {
      if (child.classList.contains('reveal')) child.style.transitionDelay = `${i * 0.1}s`;
    });
  });

  // ── PROCESS: auto-advance every 4s with progress bar ──────────────────
  const stepDataEn = [
    {
      title: 'Discovery',
      body: 'We start by understanding your business, goals, and audience. Deep discovery ensures everything we build is purposeful and targeted.'
    },
    {
      title: 'Ideas & Design',
      body: 'We translate insights into beautiful, high-fidelity designs in Figma, every pixel, spacing, and interaction crafted before a line of code is written.'
    },
    {
      title: 'Development',
      body: 'Pixel-perfect implementation. Fast, clean, semantic code optimised for performance, SEO, and every device and browser.'
    },
    {
      title: 'Launch',
      body: 'We test thoroughly, then go live. Post-launch support included, your site is monitored and ready from day one.'
    }
  ];
  const stepDataFr = [
    {
      title: 'Découverte',
      body: 'Nous commençons par comprendre votre activité, vos objectifs et votre audience. Une découverte approfondie pour bâtir quelque chose de ciblé et efficace.'
    },
    {
      title: 'Idées & Design',
      body: 'Nous transformons vos insights en designs haute-fidélité sur Figma, chaque pixel, espacement et interaction pensés avant d\'écrire une seule ligne de code.'
    },
    {
      title: 'Développement',
      body: 'Intégration pixel-perfect. Code propre, rapide et sémantique, optimisé pour la performance, le SEO et tous les appareils.'
    },
    {
      title: 'Mise en ligne',
      body: 'Nous testons rigoureusement, puis nous mettons en ligne. Support post-lancement inclus, votre site est suivi et opérationnel dès le premier jour.'
    }
  ];
  function getStepData() {
    if (typeof currentLang !== 'undefined') {
      if (currentLang === 'fr') return stepDataFr;
    }
    return stepDataEn;
  }
  const stepData = getStepData();

  const stepImages = [
    'https://images.unsplash.com/photo-1552664730-d307ca884978?w=600&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1561070791-2526d30994b5?w=600&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1498050108023-c5249f4df085?w=600&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=600&q=80&auto=format&fit=crop'
  ];

  const STEP_DURATION = 8000; // 8 seconds per step
  const TICK = 50;            // progress bar update interval (ms)
  let activeStep = 0;
  let progressTimer = null;
  let elapsed = 0;
  let isPaused = false;

  function renderSteps(idx) {
    const container = document.getElementById('processSteps');
    container.innerHTML = getStepData().map((s, i) => {
      if (i === idx) {
        return `<div class="process-step active" data-step-index="${i}">
          <div class="step-title-row">
            <div class="step-num-circle">0${i+1}</div>
            <div class="step-title">${s.title}</div>
          </div>
          <img class="step-card-img" src="${stepImages[i]}" alt="${s.title}" width="800" height="600" loading="lazy">
          <p class="step-body">${s.body}</p>
          <div class="step-progress-bar">
            <div class="step-progress-fill" id="stepProgressFill"></div>
          </div>
        </div>`;
      }
      return `<div class="process-step" data-step-index="${i}">
        <div class="step-num-circle">0${i+1}</div>
        <div class="step-title">${s.title}</div>
      </div>`;
    }).join('');
  }

  function switchImage(idx) {
    document.querySelectorAll('.process-img-slide').forEach((el, i) => {
      el.classList.toggle('active', i === idx);
    });
  }

  function setStep(idx, resetProgress = true) {
    activeStep = idx;
    renderSteps(idx);
    switchImage(idx);
    if (resetProgress) {
      elapsed = 0;
      if (progressTimer) clearInterval(progressTimer);
      if (!isPaused) startProgress();
    }
  }

  function startProgress() {
    progressTimer = setInterval(() => {
      if (isPaused) return;
      elapsed += TICK;
      const pct = Math.min((elapsed / STEP_DURATION) * 100, 100);
      const fill = document.getElementById('stepProgressFill');
      if (fill) fill.style.width = pct + '%';
      if (elapsed >= STEP_DURATION) {
        elapsed = 0;
        activeStep = (activeStep + 1) % getStepData().length;
        setStep(activeStep, false);
      }
    }, TICK);
  }

  function pauseAuto() {
    isPaused = true;
  }
  function resumeAuto() {
    isPaused = false;
  }

  // Pause when section is off-screen, resume when visible
  const processSection = document.getElementById('process');
  if (processSection) {
    const procObs = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) { isPaused = false; }
        else { isPaused = true; }
      });
    }, { threshold: 0.2 });
    procObs.observe(processSection);
  }

  // Init
  setStep(0);

  // ── TESTIMONIALS: animated swipe ───────────────────────────────────────
  const testiData = [
    {
      cards: [
        { text: "Notre ancien site avait été piraté, on avait besoin d'une solution fiable et rapide. Louiss Web Studio a reconstruit toute la plateforme de location, propre, rapide et sécurisée. On recommande.", text_en: "Our old site had been hacked, we needed a reliable and fast solution. Louiss Web Studio rebuilt our entire rental platform, clean, fast, and secure. We recommend them.", text_fr: "Notre ancien site avait été piraté, on avait besoin d'une solution fiable et rapide. Louiss Web Studio a reconstruit toute la plateforme de location, propre, rapide et sécurisée. On recommande.", name: "Soufiane El Majdoub", name_en: "Soufiane El Majdoub", name_fr: "Soufiane El Majdoub", role: "CEO, El Majdoub Immobilier", role_en: "CEO, El Majdoub Immobilier", role_fr: "PDG, El Majdoub Immobilier", img: "assets/images/clients/el-majdoub-client.webp" },
        { text: "Working with Reda was an absolute game-changer for my business. I needed a website that looked premium but also loaded fast on mobile, and they delivered exactly that. […] Highly recommended!", text_en: "Working with Reda was an absolute game-changer for my business. I needed a website that looked premium but also loaded fast on mobile, and they delivered exactly that. […] Highly recommended!", text_fr: "Travailler avec Reda a vraiment tout changé pour mon entreprise. Je voulais un site haut de gamme mais aussi rapide sur mobile, et c'est exactement ce qu'ils ont livré. […] Je recommande vivement !", name: "Anass Lwzany", role: "Google review", role_en: "Google review", role_fr: "Avis Google", rating: 5 },
        { text: "Nous avions besoin d'une plateforme immobilière fonctionnant en français, anglais et arabe, avec une équipe capable de gérer nos annonces sans dépendre d'un développeur. Louiss Web Studio a livré exactement ça, professionnel du début à la fin.", text_en: "We needed a real estate platform working in French, English and Arabic, with a team able to manage our listings without depending on a developer. Louiss Web Studio delivered exactly that, professional from start to finish.", text_fr: "Nous avions besoin d'une plateforme immobilière fonctionnant en français, anglais et arabe, avec une équipe capable de gérer nos annonces sans dépendre d'un développeur. Louiss Web Studio a livré exactement ça, professionnel du début à la fin.", name: "Monsef Hajji", name_en: "Monsef Hajji", name_fr: "Monsef Hajji", role: "CEO, Maison Monchef", role_en: "CEO, Maison Monchef", role_fr: "PDG, Maison Monchef", img: "assets/images/clients/maison-monchef-client.webp" },
        { text: "A huge thank you to Mr Reda for the remarkable work on our new website. He understood our brand's identity and translated it into a modern, clean and attractive design. Our clients are already giving us excellent feedback.", text_en: "A huge thank you to Mr Reda for the remarkable work on our new website. He understood our brand's identity and translated it into a modern, clean and attractive design. Our clients are already giving us excellent feedback.", text_fr: "Un immense merci à Mr Reda pour le travail remarquable réalisé sur notre nouveau site internet. Il a su comprendre l'identité de notre marque et la traduire avec un design moderne, épuré et attractif. Nos clients nous font déjà d'excellents retours.", name: "Idriss Tadlaoui", role: "Google review", role_en: "Google review", role_fr: "Avis Google", rating: 5 },
        { text: "I am incredibly impressed by the quality of their work. Not only is the design visually stunning, but the performance, mobile responsiveness, and clean architecture are top-notch.", text_en: "I am incredibly impressed by the quality of their work. Not only is the design visually stunning, but the performance, mobile responsiveness, and clean architecture are top-notch.", text_fr: "Je suis vraiment impressionné par la qualité de leur travail. Le design est magnifique, mais les performances, la réactivité mobile et l'architecture du code sont également excellentes.", name: "Othman Abaakil", name_en: "Othman Abaakil", name_fr: "Othman Abaakil", role: "Software Engineer", role_en: "Software Engineer", role_fr: "Ingénieur Logiciel", img: "assets/images/clients/othman-abaakil-client.webp", rating: 5 },
        { text: "I had a lot of specific technical requirements and a tight deadline, but Louis handled everything perfectly. They fixed all the speed bottlenecks my old site had and created a clean, modern design that's very user-friendly. […] 10/10 service.", text_en: "I had a lot of specific technical requirements and a tight deadline, but Louis handled everything perfectly. They fixed all the speed bottlenecks my old site had and created a clean, modern design that's very user-friendly. […] 10/10 service.", text_fr: "J'avais beaucoup d'exigences techniques et un délai serré, mais Louis a tout géré parfaitement. Ils ont corrigé toutes les lenteurs de mon ancien site et créé un design épuré, moderne et très facile à utiliser. […] Service 10/10.", name: "Mohamed Elguemmoudi", role: "Google review", role_en: "Google review", role_fr: "Avis Google", rating: 5 },
        { text: "I really recommend this studio, they are very professional, their work is top notch!", text_en: "I really recommend this studio, they are very professional, their work is top notch!", text_fr: "Je recommande vraiment ce studio, ils sont très professionnels, leur travail est excellent !", name: "Khalid Oussi", name_en: "Khalid Oussi", name_fr: "Khalid Oussi", role: "CEO, Clothing Brand", role_en: "CEO, Clothing Brand", role_fr: "PDG, Marque de Vêtements", img: "assets/images/clients/khalid-oussi-client.webp", rating: 5 },
        { text: "Super professional, creative, and fast. They completely transformed our online presence and made the whole process stress-free. The mobile optimization is flawless. Will definitely work with them again on future projects!", text_en: "Super professional, creative, and fast. They completely transformed our online presence and made the whole process stress-free. The mobile optimization is flawless. Will definitely work with them again on future projects!", text_fr: "Super professionnels, créatifs et rapides. Ils ont complètement transformé notre présence en ligne, sans aucun stress. L'optimisation mobile est impeccable. Nous retravaillerons avec eux sur de futurs projets, c'est sûr !", name: "Hassan", role: "Google review", role_en: "Google review", role_fr: "Avis Google", rating: 5 },
        { text: "J'ai fait appel à Louiss Web Studio pour la création de mon site web à Tanger et le résultat a dépassé mes attentes. Reda a livré un site moderne, rapide et optimisé pour le référencement local. Je recommande vivement pour toute entreprise au Maroc qui cherche un développeur web sérieux.", text_en: "I hired Louiss Web Studio to create my website in Tangier and the result exceeded my expectations. Reda delivered a modern, fast site optimized for local SEO. I highly recommend them for any business in Morocco looking for a serious web developer.", text_fr: "J'ai fait appel à Louiss Web Studio pour la création de mon site web à Tanger et le résultat a dépassé mes attentes. Reda a livré un site moderne, rapide et optimisé pour le référencement local. Je recommande vivement pour toute entreprise au Maroc qui cherche un développeur web sérieux.", name: "Arwa Banouni", name_en: "Arwa Banouni", name_fr: "Arwa Banouni", role: "Photographer", role_en: "Photographer", role_fr: "Photographe", img: "assets/images/clients/arwa-banouni-client.webp", rating: 5 },
        { text: "Great guidance during the whole process, took the time to explain different steps and delivered an outstanding result, thank you!", text_en: "Great guidance during the whole process, took the time to explain different steps and delivered an outstanding result, thank you!", text_fr: "Un excellent accompagnement tout au long du projet : il a pris le temps d'expliquer les différentes étapes et a livré un résultat remarquable, merci !", name: "Jojo Jaw", role: "Google review", role_en: "Google review", role_fr: "Avis Google", rating: 5 },
        { text: "We really like the service, website was delivered with good quality.", text_en: "We really like the service, website was delivered with good quality.", text_fr: "Nous avons vraiment apprécié le service, le site a été livré avec une bonne qualité.", name: "Oussama Boukrim", name_en: "Oussama Boukrim", name_fr: "Oussama Boukrim", role: "Entrepreneur", role_en: "Entrepreneur", role_fr: "Entrepreneur", img: "assets/images/clients/oussama-boukrim-client.webp", rating: 5 },
        { text: "We wanted a VIP transport website and Louiss impressed us, very good service. I recommend it to everyone.", text_en: "We wanted a VIP transport website and Louiss impressed us, very good service. I recommend it to everyone.", text_fr: "Nous voulions un site de transport VIP et Louiss nous a impressionnés, très bon service. Je le recommande à tout le monde.", name: "Adil Lachkar", role: "Google review", role_en: "Google review", role_fr: "Avis Google", rating: 5 }
      ]
    }
  ];
  // The list is output TESTI_COPIES times so the row can loop without a seam;
  // the repeats are hidden from screen readers.
  const TESTI_COPIES = 3;
  window.renderTestiCards = function() {
    const esc = s => s.replace(/"/g, '&quot;');
    const tr = (c, key) => {
      const en = c[key + '_en'] || c[key];
      return `data-en="${esc(en)}" data-fr="${esc(c[key + '_fr'] || en)}"`;
    };
    const cards = testiData.flatMap(p => p.cards);
    const render = hidden => cards.map(c => {
      const name = c.name_en || c.name;
      const avatar = c.img
        ? `<img src="${c.img}" alt="" width="96" height="96" loading="lazy" draggable="false">`
        : name.trim().charAt(0).toUpperCase();
      return `<figure class="kw-box"${hidden ? ' aria-hidden="true"' : ''}>
        <figcaption class="kw-who">
          <span class="kw-avatar">${avatar}</span>
          <span class="kw-name"><span ${tr(c, 'name')}>${name}</span><span ${tr(c, 'role')}>${c.role_en || c.role}</span></span>
        </figcaption>
        <blockquote class="kw-quote" ${tr(c, 'text')}>${c.text_en || c.text}</blockquote>
      </figure>`;
    }).join('');
    return Array.from({ length: TESTI_COPIES }, (_, i) => render(i > 0)).join('');
  };

  // Init: render the cards, then drift the row. It pauses under the mouse, can
  // be dragged or scrolled sideways, and stays still for reduced-motion users.
  // Only the track's transform is touched, so re-rendering its contents on a
  // language switch (index-lang.js) or CMS load (index-cms.js) is safe.
  (function initTesti() {
    const row = document.getElementById('testiRow');
    const track = document.getElementById('testiGrid');
    if (!row || !track) return;

    track.innerHTML = renderTestiCards();
    const lang = localStorage.getItem('ls_lang') || document.documentElement.lang;
    track.querySelectorAll('[data-en]').forEach(el => {
      const val = el.getAttribute('data-' + lang);
      if (val) el.innerHTML = val;
    });

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let x = 0, period = 0, last = 0, raf = 0;
    let visible = false, hovered = false, dragging = false, startX = 0, startPos = 0;

    const measure = () => {
      const first = track.children[0];
      const repeat = track.children[track.children.length / TESTI_COPIES];
      period = first && repeat ? repeat.offsetLeft - first.offsetLeft : 0;
    };
    const place = () => {
      if (period > 0) x = -(((-x % period) + period) % period);
      track.style.transform = `translate3d(${x}px,0,0)`;
    };
    const tick = now => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (!hovered && !dragging && !reduced.matches) {
        x -= dt * Math.max(28, window.innerWidth * 0.035);
        place();
      }
      raf = visible ? requestAnimationFrame(tick) : 0;
    };

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    }).observe(row);
    new ResizeObserver(() => { measure(); place(); }).observe(track);

    row.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hovered = true; });
    row.addEventListener('pointerleave', () => { hovered = false; });
    row.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startPos = x;
      row.setPointerCapture(e.pointerId);
      row.classList.add('is-dragging');
    });
    row.addEventListener('pointermove', e => {
      if (!dragging) return;
      x = startPos + e.clientX - startX;
      place();
    });
    const endDrag = () => { dragging = false; row.classList.remove('is-dragging'); };
    row.addEventListener('pointerup', endDrag);
    row.addEventListener('pointercancel', endDrag);
    row.addEventListener('wheel', e => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      x -= e.deltaX;
      place();
    }, { passive: false });
  })();

  // Client logos: repeat each list so the CSS animation (clients.css) loops
  // without a gap. The copies are hidden from screen readers.
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelectorAll('.clients-row').forEach(row => {
      const list = row.querySelector('ul');
      for (let i = 0; i < 2; i++) {
        const copy = list.cloneNode(true);
        copy.setAttribute('aria-hidden', 'true');
        copy.querySelectorAll('img').forEach(img => { img.alt = ''; });
        row.appendChild(copy);
      }
      row.classList.add('is-looping');
    });
  }

  // Fallback: ensure all reveal elements become visible within 2.5s regardless
  setTimeout(() => {
    document.querySelectorAll('.reveal:not(.visible)').forEach(el => {
      el.classList.add('visible');
    });
  }, 2500);

  // ── FAQ ACCORDION ─────────────────────────────────────────────────────────
  function toggleFaq(questionEl) {
    const item = questionEl.closest('.faq-item');
    const isOpen = item.classList.contains('open');
    // Close all
    document.querySelectorAll('.faq-item.open').forEach(el => {
      el.classList.remove('open');
    });
    // Open clicked if it was closed
    if (!isOpen) item.classList.add('open');
  }

  // ── Event wiring (replaces former inline on* handlers; CSP-safe) ──────────
  // FAQ: each question toggles its accordion item.
  document.querySelectorAll('.faq-question').forEach(q => {
    q.addEventListener('click', () => toggleFaq(q));
  });

  // PROCESS steps: delegate clicks on the (re-rendered) steps container, and
  // pause/resume the auto-advance while the pointer is over the list.
  const stepsContainer = document.getElementById('processSteps');
  if (stepsContainer) {
    stepsContainer.addEventListener('click', e => {
      const step = e.target.closest('.process-step');
      if (step && step.dataset.stepIndex != null) setStep(Number(step.dataset.stepIndex));
    });
    stepsContainer.addEventListener('mouseenter', pauseAuto);
    stepsContainer.addEventListener('mouseleave', resumeAuto);
  }

  // ── Start the hero mockup strip after load ──
  // The strip is held paused by CSS (html:not(.strip-go) rule) so it doesn't
  // scroll the lazy card images into view during the LCP/Speed-Index window.
  // Kick it off once the page has loaded and the main thread is idle.
  (function startHeroStrip() {
    var go = function () { document.documentElement.classList.add('strip-go'); };
    var kick = function () {
      if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2500 });
      else setTimeout(go, 1200);
    };
    if (document.readyState === 'complete') kick();
    else window.addEventListener('load', kick, { once: true });
  })();
