(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const navbar = document.getElementById('site-navbar');
  const track = document.getElementById('track');
  const heroOverlay = document.getElementById('hero-overlay');
  const heroSplit = document.getElementById('hero-split');
  const heroScrim = document.querySelector('.hero-scrim');

  // Show business name for 3 seconds, then transition to Left & Right features
  // and cycle the three right-side features one after another when each ends.
  const featureItems = Array.from(document.querySelectorAll('.hero-features li'));
  let featureIdx = 0;

  function showFeature(idx) {
    featureItems.forEach((item, i) => {
      item.classList.remove('is-leaving');
      item.classList.toggle('is-active', i === idx);
    });
  }

  function startFeatureSequence() {
    if (featureItems.length === 0) return;
    showFeature(0);

    if (prefersReducedMotion || featureItems.length < 2) return;

    const HOLD_MS = 2600;
    const EXIT_MS = 520;

    function cycleNext() {
      const current = featureItems[featureIdx];
      current.classList.remove('is-active');
      current.classList.add('is-leaving');

      // Wait until the current feature finishes exiting before showing the next
      setTimeout(() => {
        current.classList.remove('is-leaving');
        featureIdx = (featureIdx + 1) % featureItems.length;
        showFeature(featureIdx);
        setTimeout(cycleNext, HOLD_MS);
      }, EXIT_MS);
    }

    setTimeout(cycleNext, HOLD_MS);
  }

  if (heroOverlay) {
    const showFeatures = () => {
      heroOverlay.classList.add('is-features');
      if (heroSplit) heroSplit.removeAttribute('aria-hidden');
      startFeatureSequence();
    };

    if (prefersReducedMotion) {
      showFeatures();
    } else {
      setTimeout(showFeatures, 3000);
    }
  }

  let ticking = false;

  function updateUI() {
    ticking = false;
    const scrollY = window.scrollY || window.pageYOffset || 0;

    if (navbar) {
      navbar.classList.toggle('is-scrolled', scrollY > 40);
    }

    if (track && heroOverlay && heroScrim) {
      const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, scrollY / maxScroll));
      // Gently clear hero text as you scroll into the gate so the room tour plays unobstructed
      const fade = Math.max(0, 1 - progress / 0.22);
      heroOverlay.style.opacity = fade.toFixed(3);
      heroOverlay.style.transform = `translate3d(0, ${((1 - fade) * -22).toFixed(1)}px, 0)`;
      heroOverlay.style.visibility = fade > 0.01 ? 'visible' : 'hidden';
      heroScrim.style.opacity = (0.18 + fade * 0.82).toFixed(3);
    }
  }

  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateUI);
      }
    },
    { passive: true }
  );
  updateUI();

  // Plot category filters
  const filterBtns = document.querySelectorAll('.filter-btn');
  const plotCards = document.querySelectorAll('.plot-card');
  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const filter = btn.getAttribute('data-filter');
      filterBtns.forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      plotCards.forEach((card) => {
        const show = filter === 'all' || card.getAttribute('data-category') === filter;
        card.hidden = !show;
      });
    });
  });

  // Inquiry form confirmation
  const form = document.getElementById('inquiry-form');
  const feedback = document.getElementById('form-feedback');
  if (form && feedback) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      feedback.hidden = false;
      form.reset();
    });
  }
})();
