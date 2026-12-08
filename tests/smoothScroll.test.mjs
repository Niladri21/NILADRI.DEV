import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WHEEL_CONFIG,
  normalizeWheelDelta,
  normalizeNotchDelta,
  smoothingFactor,
  resolveSectionNavigation,
  initSmoothWheel,
} from '../animations/smoothScroll.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function makeFakeWin({ reduced = false, fine = true, overlayOpen = false, sections = [], pinRange = null, initialScrollY = 0, scrollHeight = 8000 } = {}) {
  const listeners = new Map();
  const docListeners = new Map();
  let scrollY = initialScrollY;
  let rafSeq = 0;
  const rafQueue = new Map();
  let nowVal = 1000;

  const elMap = new Map();
  for (const s of sections) {
    const el = {
      id: s.id,
      offsetHeight: s.height,
      parentElement: null,
      getBoundingClientRect: () => ({ top: s.top - scrollY, height: s.height }),
    };
    elMap.set(s.id, el);
  }

  const win = {
    get scrollY() { return scrollY; },
    innerHeight: 900,
    performance: { now: () => nowVal },
    ScrollTrigger: pinRange
      ? {
          getAll: () => [
            { trigger: elMap.get('projects'), pin: true, start: pinRange.start, end: pinRange.end },
          ],
        }
      : undefined,
    document: {
      hidden: false,
      documentElement: { scrollHeight, style: { scrollBehavior: '' } },
      body: {},
      getElementById: id => elMap.get(id) || null,
      querySelector: sel => (overlayOpen && sel.includes('.open') ? {} : null),
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, new Set());
        docListeners.get(ev).add(fn);
      },
      removeEventListener: (ev, fn) => docListeners.get(ev)?.delete(fn),
    },
    matchMedia: q => ({
      matches: q.includes('reduced-motion') ? reduced : fine,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    getComputedStyle: () => ({ overflowY: 'visible' }),
    scrollTo: (_x, y) => { scrollY = y; },
    requestAnimationFrame: fn => {
      const id = ++rafSeq;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame: id => rafQueue.delete(id),
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => listeners.get(ev)?.delete(fn),
    emit: (ev, payload) => {
      for (const fn of listeners.get(ev) || []) fn(payload);
    },
    stepFrame: (dt = 16) => {
      nowVal += dt;
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, fn] of entries) fn(nowVal);
    },
    runToSettle: (dt = 34, maxFrames = 60) => {
      for (let i = 0; i < maxFrames && rafQueue.size > 0; i++) {
        win.stepFrame(dt);
      }
    },
    advanceTime: ms => { nowVal += ms; },
    pendingRafs: () => rafQueue.size,
  };
  return win;
}

const wheelEv = (deltaY, deltaMode = 0) => {
  const ev = {
    deltaMode,
    deltaY,
    deltaX: 0,
    ctrlKey: false,
    metaKey: false,
    defaultPrevented: false,
    target: null,
    prevented: false,
    preventDefault() { this.prevented = true; },
  };
  return ev;
};

const STANDARD_SECTIONS = [
  { id: 'hero', top: 0, height: 900 },
  { id: 'about', top: 900, height: 900 },
  { id: 'projects', top: 1800, height: 3300 }, // pinned: start=1800, end=4200
  { id: 'collaborators', top: 5100, height: 900 },
  { id: 'journey', top: 6000, height: 900 },
];
const PIN_RANGE = { start: 1800, end: 4200 };

test('SMOOTH SCROLL: normalizeWheelDelta & normalizeNotchDelta scale, clamp, and skip page mode', () => {
  assert.equal(normalizeWheelDelta({ deltaMode: 0, deltaY: 100 }), 145);
  assert.equal(normalizeWheelDelta({ deltaMode: 1, deltaY: 3 }), 3 * WHEEL_CONFIG.lineHeight * WHEEL_CONFIG.multiplier);
  assert.equal(normalizeWheelDelta({ deltaMode: 0, deltaY: 1000 }), WHEEL_CONFIG.maxStep);
  assert.equal(normalizeWheelDelta({ deltaMode: 2, deltaY: 1 }), null);

  assert.equal(normalizeNotchDelta({ deltaMode: 0, deltaY: 100 }), 100);
  assert.equal(normalizeNotchDelta({ deltaMode: 0, deltaY: 500 }), WHEEL_CONFIG.notchCap);
  assert.equal(normalizeNotchDelta({ deltaMode: 2, deltaY: 1 }), null);
});

test('SMOOTH SCROLL: smoothingFactor is monotonic and bounded in [0, 1)', () => {
  assert.equal(smoothingFactor(0), 0);
  const f16 = smoothingFactor(16);
  const f64 = smoothingFactor(64);
  assert.ok(f16 > 0 && f16 < f64 && f64 < 1);
});

test('SMOOTH SCROLL: falls back to smooth continuous scroll when no section anchors exist', () => {
  const win = makeFakeWin({ sections: [] });
  const destroy = initSmoothWheel(win);

  const ev = wheelEv(100);
  win.emit('wheel', ev);
  assert.equal(ev.prevented, true);
  assert.equal(win.document.documentElement.style.scrollBehavior, 'auto');

  win.runToSettle(16, 40);
  assert.equal(win.scrollY, 145);
  assert.equal(win.document.documentElement.style.scrollBehavior, '');
  destroy();
});

test('SECTION STEP: 5 conventional wheel notches trigger one smooth transition to next section', () => {
  const win = makeFakeWin({ sections: STANDARD_SECTIONS, pinRange: PIN_RANGE, initialScrollY: 0 });
  const destroy = initSmoothWheel(win);

  // 4 notches (400px < 500px threshold) should NOT start a section jump
  for (let i = 0; i < 4; i++) {
    win.advanceTime(40);
    win.emit('wheel', wheelEv(100));
  }
  assert.equal(win.pendingRafs(), 0, '4 notches should not trigger section jump yet');
  assert.equal(win.scrollY, 0);

  // 5th notch reaches 500px -> triggers smooth transition to #about (900)
  win.advanceTime(40);
  win.emit('wheel', wheelEv(100));
  assert.ok(win.pendingRafs() > 0, '5th notch must start section transition');

  win.runToSettle(40, 30);
  assert.equal(win.scrollY, 900);
  assert.equal(win.document.documentElement.style.scrollBehavior, '');
  destroy();
});

test('SECTION STEP: 5 opposite notches return to previous section and direction reversal resets accumulation', () => {
  const win = makeFakeWin({ sections: STANDARD_SECTIONS, pinRange: PIN_RANGE, initialScrollY: 900 });
  const destroy = initSmoothWheel(win);

  // 3 notches down, then reverse to 4 notches up -> must NOT trigger yet
  for (let i = 0; i < 3; i++) {
    win.advanceTime(30);
    win.emit('wheel', wheelEv(100));
  }
  for (let i = 0; i < 4; i++) {
    win.advanceTime(30);
    win.emit('wheel', wheelEv(-100));
  }
  assert.equal(win.pendingRafs(), 0, 'Reversing direction must reset previous accumulation');

  // 5th upward notch returns smoothly to #hero (0)
  win.advanceTime(30);
  win.emit('wheel', wheelEv(-100));
  assert.ok(win.pendingRafs() > 0);
  win.runToSettle(40, 30);
  assert.equal(win.scrollY, 0);
  destroy();
});

test('TRANSITION LOCK: extra notches during active transition and cooldown do not double-jump', () => {
  const win = makeFakeWin({ sections: STANDARD_SECTIONS, pinRange: PIN_RANGE, initialScrollY: 0 });
  const destroy = initSmoothWheel(win);

  // Trigger #hero -> #about (900)
  for (let i = 0; i < 5; i++) {
    win.advanceTime(30);
    win.emit('wheel', wheelEv(100));
  }
  win.stepFrame(16);
  win.stepFrame(100);
  assert.ok(win.scrollY > 0 && win.scrollY < 900);

  // Fire 8 more notches while transition is in flight -> must be locked/ignored
  for (let i = 0; i < 8; i++) {
    win.advanceTime(20);
    win.emit('wheel', wheelEv(100));
  }
  win.runToSettle(40, 30);
  assert.equal(win.scrollY, 900, 'Must land cleanly on #about without double-jumping to #projects');

  // Immediately fire 5 notches inside cooldown window -> still locked
  for (let i = 0; i < 5; i++) {
    win.advanceTime(10);
    win.emit('wheel', wheelEv(100));
  }
  assert.equal(win.pendingRafs(), 0, 'Cooldown must prevent immediate double transition');
  destroy();
});

test('PROJECTS PIN: horizontal gallery stays navigable and never skips to Collaborators before pinEnd', () => {
  const anchors = STANDARD_SECTIONS.map(s => ({ ...s, bottom: s.top + s.height }));

  // Mid-pin scrolling down stays continuous (clamped to pinEnd = 4200)
  const midDown = resolveSectionNavigation(2400, 900, 1, anchors, PIN_RANGE);
  assert.equal(midDown.mode, 'continuous');
  assert.equal(midDown.clampMax, 4200);

  // At pinEnd (4200) scrolling down targets #collaborators (5100)
  const endDown = resolveSectionNavigation(4200, 900, 1, anchors, PIN_RANGE);
  assert.equal(endDown.mode, 'section');
  assert.equal(endDown.targetId, 'collaborators');
  assert.equal(endDown.targetY, 5100);

  // Returning up from #collaborators (5100) lands at pinEnd (4200) so user traverses gallery in reverse
  const backToProj = resolveSectionNavigation(5100, 900, -1, anchors, PIN_RANGE);
  assert.equal(backToProj.mode, 'section');
  assert.equal(backToProj.targetId, 'projects');
  assert.equal(backToProj.targetY, 4200);

  // Mid-pin scrolling up stays continuous (clamped to pinStart = 1800)
  const midUp = resolveSectionNavigation(3000, 900, -1, anchors, PIN_RANGE);
  assert.equal(midUp.mode, 'continuous');
  assert.equal(midUp.clampMin, 1800);

  // At pinStart (1800) scrolling up targets #about (900)
  const startUp = resolveSectionNavigation(1800, 900, -1, anchors, PIN_RANGE);
  assert.equal(startUp.mode, 'section');
  assert.equal(startUp.targetId, 'about');
  assert.equal(startUp.targetY, 900);
});

test('SMOOTH SCROLL: leaves trackpads, reduced motion, open overlays native, and yields to keyboard', () => {
  // 1. Trackpad small delta (< 40px)
  const w1 = makeFakeWin({ sections: STANDARD_SECTIONS });
  const d1 = initSmoothWheel(w1);
  const e1 = wheelEv(12);
  w1.emit('wheel', e1);
  assert.equal(e1.prevented, false, 'Trackpad gesture should stay native');
  d1();

  // 2. prefers-reduced-motion: reduce
  const w2 = makeFakeWin({ reduced: true, sections: STANDARD_SECTIONS });
  const d2 = initSmoothWheel(w2);
  const e2 = wheelEv(100);
  w2.emit('wheel', e2);
  assert.equal(e2.prevented, false, 'Reduced motion should disable wheel interception');
  d2();

  // 3. Open modal overlay
  const w3 = makeFakeWin({ overlayOpen: true, sections: STANDARD_SECTIONS });
  const d3 = initSmoothWheel(w3);
  const e3 = wheelEv(100);
  w3.emit('wheel', e3);
  assert.equal(e3.prevented, false, 'Open modal should keep native scrolling');
  d3();

  // 4. Keyboard interrupts active section transition
  const w4 = makeFakeWin({ sections: STANDARD_SECTIONS, pinRange: PIN_RANGE });
  const d4 = initSmoothWheel(w4);
  for (let i = 0; i < 5; i++) {
    w4.advanceTime(30);
    w4.emit('wheel', wheelEv(100));
  }
  w4.stepFrame(50);
  assert.ok(w4.pendingRafs() > 0);
  w4.emit('keydown', { key: 'ArrowDown' });
  assert.equal(w4.pendingRafs(), 0);
  assert.equal(w4.document.documentElement.style.scrollBehavior, '');
  d4();
});

test('SCROLL UI: single wheel handler, smoothScroll loaded, and section-progress indicator wired', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const script = fs.readFileSync(path.join(rootDir, 'script.js'), 'utf8');

  assert.ok(html.includes('animations/smoothScroll.js'), 'index.html must load animations/smoothScroll.js');
  assert.ok(html.includes('id="sec-ind"') && html.includes('id="sec-fill"'), 'index.html must render #sec-ind indicator');
  assert.ok(css.includes('#sec-ind') && css.includes('#sec-ind .sec-bar'), 'styles.css must style #sec-ind');
  assert.equal(script.includes("addEventListener('wheel'"), false, 'script.js must not have a conflicting wheel listener');
});
