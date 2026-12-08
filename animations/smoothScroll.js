// NILADRI.DEV — Desktop Section-Based & Smooth Wheel Navigation
//
// Preserves smooth wheel easing for fine/in-section movement and adds desktop
// section-step navigation: ~5 conventional mouse-wheel notches (~500px accumulated)
// smoothly transition to the next or previous major section.
//
// - Respects the pinned horizontal #projects gallery: never skips to #collaborators
//   (or back to #about) until the horizontal gallery has been traversed.
// - Respects tall sections (> 1 viewport) so no content is skipped.
// - Locks repeated transitions during an active transition + brief cooldown.
// - Leaves touch, trackpads, reduced motion, zoom, horizontal gestures, form fields,
//   scrollable panels, keyboard navigation, anchor links, and scrollbar dragging native.

export const WHEEL_CONFIG = {
  multiplier: 1.45,          // distance per wheel notch for continuous/in-section scroll
  lineHeight: 33,            // px per line for line-mode wheels (Firefox: 3 lines ~ 100px)
  maxStep: 320,              // clamp one continuous event
  maxLeadRatio: 1.25,        // max continuous lead ahead of scrollY
  tau: 75,                   // continuous easing time constant in ms
  burstGap: 140,             // ms of silence that starts a new gesture
  trackpadThreshold: 40,     // first delta below this (pixel mode) => trackpad, stay native
  sectionStepThreshold: 500, // ~5 conventional 100px mouse-wheel notches => 1 section transition
  notchCap: 140,             // cap single notch contribution so 1 flick can't instantly hit 5 notches
  accumResetMs: 900,         // reset accumulated notches after a pause
  transitionDuration: 680,   // smooth ease-out duration (ms) for a section transition
  transitionCooldown: 180,   // post-transition cooldown (ms) to prevent accidental double-jumps
  sectionIds: ['hero', 'about', 'projects', 'collaborators', 'journey', 'ach', 'tech', 'contact'],
};

const BLOCKERS = 'input, textarea, select, [contenteditable="true"], [data-native-scroll]';
const OPEN_OVERLAYS = '#modal.open, #collab-modal.open, #menu.open';

// Converts a wheel event to the scaled, clamped pixel distance for continuous scrolling.
// Returns null for page-mode deltas, which are left to the browser.
export function normalizeWheelDelta(e, cfg = WHEEL_CONFIG) {
  if (e.deltaMode === 2) return null;
  const px = e.deltaMode === 1 ? e.deltaY * cfg.lineHeight : e.deltaY;
  const scaled = px * cfg.multiplier;
  return Math.max(-cfg.maxStep, Math.min(cfg.maxStep, scaled));
}

// Normalizes a single wheel event into a capped notch delta for section-step accumulation.
export function normalizeNotchDelta(e, cfg = WHEEL_CONFIG) {
  if (e.deltaMode === 2) return null;
  const px = e.deltaMode === 1 ? e.deltaY * cfg.lineHeight : e.deltaY;
  return Math.max(-cfg.notchCap, Math.min(cfg.notchCap, px));
}

// Frame-rate independent easing for continuous scrolling.
export function smoothingFactor(dt, tau = WHEEL_CONFIG.tau) {
  return 1 - Math.exp(-Math.max(0, dt) / tau);
}

// Cubic ease-out for controlled section transitions (responsive start, gentle landing).
export function easeOutCubic(t) {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

function isElementLike(node) {
  return Boolean(node && typeof node.closest === 'function');
}

// True when the wheel should scroll a nested panel instead of the page.
function nestedCanScroll(win, start, dy) {
  let el = start;
  const body = win.document.body;
  while (el && el !== body && el !== win.document.documentElement) {
    const style = win.getComputedStyle(el);
    if (/(auto|scroll|overlay)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) {
      const canDown = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      const canUp = el.scrollTop > 0;
      if ((dy > 0 && canDown) || (dy < 0 && canUp)) return true;
    }
    el = el.parentElement;
  }
  return false;
}

// Reads the live vertical span of the pinned #projects section, if pinned by ScrollTrigger.
export function getProjectsPinRange(win) {
  const proj = win.document.getElementById('projects');
  if (!proj) return null;

  if (win.ScrollTrigger && typeof win.ScrollTrigger.getAll === 'function') {
    const pinSt = win.ScrollTrigger.getAll().find(st => st.trigger === proj && st.pin);
    if (pinSt && typeof pinSt.start === 'number' && typeof pinSt.end === 'number' && pinSt.end > pinSt.start) {
      return { start: pinSt.start, end: pinSt.end };
    }
  }

  const parent = proj.parentElement;
  if (parent && parent.classList && parent.classList.contains('pin-spacer')) {
    const rect = parent.getBoundingClientRect();
    const start = win.scrollY + rect.top;
    const span = Math.max(0, (parent.offsetHeight || rect.height) - (proj.offsetHeight || win.innerHeight));
    if (span > 10) return { start, end: start + span };
  }

  return null;
}

// Computes the ordered top/bottom document coordinates for all major sections.
export function getSectionAnchors(win, sectionIds = WHEEL_CONFIG.sectionIds) {
  const anchors = [];
  for (const id of sectionIds) {
    const el = win.document.getElementById(id);
    if (!el) continue;
    const box = el.parentElement && el.parentElement.classList && el.parentElement.classList.contains('pin-spacer')
      ? el.parentElement
      : el;
    const rect = box.getBoundingClientRect();
    const top = Math.max(0, Math.round(win.scrollY + rect.top));
    const height = Math.max(1, Math.round(rect.height || box.offsetHeight || win.innerHeight));
    anchors.push({ id, top, bottom: top + height, height });
  }
  return anchors;
}

// Decides whether a wheel gesture in direction `dir` (+1 down, -1 up) should stay in
// continuous scrolling (inside pinned #projects or a tall section) or target an adjacent section.
export function resolveSectionNavigation(scrollY, innerHeight, dir, anchors, pinRange) {
  if (!anchors.length) return { mode: 'continuous' };

  // 1. Pinned #projects horizontal gallery guard:
  //    Never jump past #projects until the horizontal track reaches pinEnd (down) or pinStart (up).
  if (pinRange) {
    const inPin = scrollY >= pinRange.start - 6 && scrollY <= pinRange.end + 6;
    if (inPin) {
      if (dir > 0 && scrollY < pinRange.end - 12) {
        return { mode: 'continuous', clampMax: pinRange.end };
      }
      if (dir < 0 && scrollY > pinRange.start + 12) {
        return { mode: 'continuous', clampMin: pinRange.start };
      }
    }
  }

  // Find current active section index using upper-mid viewport probe.
  const probe = scrollY + innerHeight * 0.35;
  let idx = 0;
  for (let i = 0; i < anchors.length; i++) {
    if (probe >= anchors[i].top) idx = i;
  }

  const cur = anchors[idx];
  const isPinnedProjects = Boolean(pinRange && cur.id === 'projects');

  // 2. Tall non-pinned sections (> 1 viewport): allow reading to section edge before stepping.
  if (!isPinnedProjects && cur.height > innerHeight + 48) {
    if (dir > 0 && scrollY + innerHeight < cur.bottom - 24) {
      return { mode: 'continuous', clampMax: Math.max(cur.top, cur.bottom - innerHeight) };
    }
    if (dir < 0 && scrollY > cur.top + 24) {
      return { mode: 'continuous', clampMin: cur.top };
    }
  }

  const nextIdx = idx + (dir > 0 ? 1 : -1);
  if (nextIdx < 0 || nextIdx >= anchors.length) {
    return { mode: 'boundary' };
  }

  // When returning UP into pinned #projects from #collaborators, land at pinEnd (card 6/6)
  // so the visitor can traverse the gallery in reverse instead of skipping straight over it.
  const next = anchors[nextIdx];
  const targetY = dir < 0 && pinRange && next.id === 'projects' ? pinRange.end : next.top;
  return { mode: 'section', targetIndex: nextIdx, targetId: next.id, targetY };
}

export function initSmoothWheel(win, cfg = WHEEL_CONFIG) {
  const doc = win.document;
  const root = doc.documentElement;
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  const fine = win.matchMedia('(hover: hover) and (pointer: fine)');
  const now = () => (win.performance && win.performance.now ? win.performance.now() : Date.now());

  let current = win.scrollY;
  let target = current;
  let expected = current;
  let raf = 0;
  let lastFrame = 0;
  let animating = false;
  let lastWheel = -Infinity;
  let burstIsWheel = false;
  let savedBehavior = '';

  // Section-step state
  let accumDelta = 0;
  let lastAccumTime = -Infinity;
  let transitioning = false;
  let transStartY = 0;
  let transTargetY = 0;
  let transStartTime = 0;
  let cooldownUntil = 0;

  const maxScroll = () => Math.max(0, root.scrollHeight - win.innerHeight);

  function stop() {
    if (raf) win.cancelAnimationFrame(raf);
    raf = 0;
    if (animating || transitioning) root.style.scrollBehavior = savedBehavior;
    animating = false;
    transitioning = false;
    current = target = expected = win.scrollY;
  }

  function beginNativeOverride() {
    if (!animating && !transitioning) {
      savedBehavior = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
    }
  }

  function continuousFrame(t) {
    raf = 0;
    if (Math.abs(win.scrollY - expected) > 2) {
      stop();
      return;
    }
    const dt = lastFrame ? t - lastFrame : 16;
    lastFrame = t;
    target = Math.min(Math.max(target, 0), maxScroll());
    current += (target - current) * smoothingFactor(dt, cfg.tau);
    if (Math.abs(target - current) < 0.5) current = target;
    win.scrollTo(0, current);
    expected = win.scrollY;
    if (current === target) {
      stop();
    } else {
      raf = win.requestAnimationFrame(continuousFrame);
    }
  }

  function transitionFrame(t) {
    raf = 0;
    if (Math.abs(win.scrollY - expected) > 4) {
      stop();
      return;
    }
    if (!transStartTime) transStartTime = t;
    const elapsed = t - transStartTime;
    const progress = Math.min(1, elapsed / cfg.transitionDuration);
    const nextY = transStartY + (transTargetY - transStartY) * easeOutCubic(progress);
    win.scrollTo(0, nextY);
    expected = win.scrollY;

    if (progress >= 1) {
      cooldownUntil = now() + cfg.transitionCooldown;
      stop();
    } else {
      raf = win.requestAnimationFrame(transitionFrame);
    }
  }

  function startContinuous() {
    current = target = expected = win.scrollY;
    beginNativeOverride();
    animating = true;
    transitioning = false;
    lastFrame = 0;
    raf = win.requestAnimationFrame(continuousFrame);
  }

  function startSectionTransition(destY) {
    const clamped = Math.min(Math.max(destY, 0), maxScroll());
    if (Math.abs(clamped - win.scrollY) < 2) {
      accumDelta = 0;
      return;
    }
    if (raf) win.cancelAnimationFrame(raf);
    beginNativeOverride();
    animating = false;
    transitioning = true;
    accumDelta = 0;
    transStartY = win.scrollY;
    transTargetY = clamped;
    transStartTime = 0;
    expected = win.scrollY;
    raf = win.requestAnimationFrame(transitionFrame);
  }

  function onWheel(e) {
    if (reduced.matches || !fine.matches) return;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.deltaY === 0) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

    const t = now();
    if (t - lastWheel > cfg.burstGap) {
      burstIsWheel = e.deltaMode === 1 || Math.abs(e.deltaY) >= cfg.trackpadThreshold;
    }
    lastWheel = t;
    if (!burstIsWheel) {
      if (animating || transitioning) stop();
      accumDelta = 0;
      return;
    }

    if (doc.querySelector(OPEN_OVERLAYS)) return;
    const el = isElementLike(e.target) ? e.target : null;
    if (el && (el.closest(BLOCKERS) || nestedCanScroll(win, el, e.deltaY))) return;

    const notch = normalizeNotchDelta(e, cfg);
    const step = normalizeWheelDelta(e, cfg);
    if (notch === null || step === null) return;

    // Prevent accidental repeated transitions during an active transition or brief cooldown.
    if (transitioning || t < cooldownUntil) {
      e.preventDefault();
      accumDelta = 0;
      return;
    }

    const dir = notch > 0 ? 1 : -1;
    const anchors = getSectionAnchors(win, cfg.sectionIds);
    const pinRange = getProjectsPinRange(win);
    const nav = resolveSectionNavigation(win.scrollY, win.innerHeight, dir, anchors, pinRange);

    if (nav.mode === 'boundary') {
      accumDelta = 0;
      return;
    }

    e.preventDefault();

    // Inside pinned #projects or a tall section: use smooth continuous wheel scrolling.
    if (nav.mode === 'continuous') {
      accumDelta = 0;
      if (!animating) startContinuous();
      const lead = win.innerHeight * cfg.maxLeadRatio;
      let next = Math.min(current + lead, Math.max(current - lead, target + step));
      if (typeof nav.clampMax === 'number') next = Math.min(next, nav.clampMax);
      if (typeof nav.clampMin === 'number') next = Math.max(next, nav.clampMin);
      target = Math.min(Math.max(next, 0), maxScroll());
      return;
    }

    // Section-step accumulation: ~5 conventional mouse-wheel notches trigger 1 smooth section jump.
    if (t - lastAccumTime > cfg.accumResetMs || (accumDelta !== 0 && Math.sign(accumDelta) !== dir)) {
      accumDelta = 0;
    }
    lastAccumTime = t;
    accumDelta += notch;

    if (Math.abs(accumDelta) >= cfg.sectionStepThreshold) {
      startSectionTransition(nav.targetY);
    }
  }

  const interrupt = () => {
    accumDelta = 0;
    cooldownUntil = 0;
    if (animating || transitioning) stop();
  };
  const onScroll = () => {
    if (!animating && !transitioning) current = target = expected = win.scrollY;
  };
  const onVisibility = () => { if (doc.hidden) interrupt(); };
  const onMotionChange = () => { if (reduced.matches) interrupt(); };

  win.addEventListener('wheel', onWheel, { passive: false });
  win.addEventListener('scroll', onScroll, { passive: true });
  win.addEventListener('pointerdown', interrupt, { passive: true });
  win.addEventListener('touchstart', interrupt, { passive: true });
  win.addEventListener('keydown', interrupt);
  doc.addEventListener('visibilitychange', onVisibility);
  if (reduced.addEventListener) reduced.addEventListener('change', onMotionChange);

  return function destroy() {
    stop();
    win.removeEventListener('wheel', onWheel, { passive: false });
    win.removeEventListener('scroll', onScroll, { passive: true });
    win.removeEventListener('pointerdown', interrupt, { passive: true });
    win.removeEventListener('touchstart', interrupt, { passive: true });
    win.removeEventListener('keydown', interrupt);
    doc.removeEventListener('visibilitychange', onVisibility);
    if (reduced.removeEventListener) reduced.removeEventListener('change', onMotionChange);
  };
}

if (typeof window !== 'undefined' && window.document) {
  if (window.__ndSmoothWheel) window.__ndSmoothWheel();
  window.__ndSmoothWheel = initSmoothWheel(window);
}
