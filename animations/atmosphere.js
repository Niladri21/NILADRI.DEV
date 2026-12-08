// NILADRI.DEV — Cinematic Living Background Engine
// Reuses existing GSAP + ScrollTrigger, uses an auto-sleeping rAF loop for desktop cursor light,
// and respects prefers-reduced-motion and light/dark themes without blocking any interaction.

const SHAPES = [
  { t: 'ci', x: '9%',  y: '18%', sz: '34px', op: 0.14, dur: '26s', del: '-3s',  dx: '16px',  dy: '-20px', r0: '0deg',   d: 0.55 },
  { t: 'ln', x: '84%', y: '15%', sz: '84px', op: 0.13, dur: '31s', del: '-9s',  dx: '-18px', dy: '14px',  r0: '28deg',  d: 0.85 },
  { t: 'sq', x: '16%', y: '68%', sz: '24px', op: 0.11, dur: '29s', del: '-5s',  dx: '14px',  dy: '18px',  r0: '15deg',  d: 0.45 },
  { t: 'ci', x: '88%', y: '62%', sz: '44px', op: 0.10, dur: '35s', del: '-14s', dx: '-16px', dy: '-22px', r0: '0deg',   d: 1.15 },
  { t: 'ln', x: '6%',  y: '44%', sz: '66px', op: 0.12, dur: '27s', del: '-11s', dx: '18px',  dy: '-12px', r0: '-34deg', d: 0.70 },
  { t: 'sq', x: '76%', y: '82%', sz: '28px', op: 0.11, dur: '33s', del: '-7s',  dx: '-14px', dy: '16px',  r0: '42deg',  d: 0.95 },
  { t: 'ci', x: '44%', y: '11%', sz: '22px', op: 0.10, dur: '25s', del: '-4s',  dx: '12px',  dy: '15px',  r0: '0deg',   d: 0.50 },
  { t: 'ln', x: '64%', y: '34%', sz: '72px', op: 0.09, dur: '38s', del: '-16s', dx: '-20px', dy: '-14px', r0: '62deg',  d: 1.25 },
  { t: 'sq', x: '31%', y: '86%', sz: '20px', op: 0.10, dur: '28s', del: '-8s',  dx: '15px',  dy: '-16px', r0: '19deg',  d: 0.65 },
  { t: 'ci', x: '92%', y: '36%', sz: '26px', op: 0.12, dur: '32s', del: '-12s', dx: '-12px', dy: '18px',  r0: '0deg',   d: 0.80 },
];

let cleanupFn = null;

function ensureAtmosphereDOM() {
  let root = document.getElementById('atmosphere');
  if (!root) {
    root = document.createElement('div');
    root.id = 'atmosphere';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="atmo-lights">
        <div class="atmo-field f1"><div class="atmo-orb o1"></div></div>
        <div class="atmo-field f2"><div class="atmo-orb o2"></div></div>
        <div class="atmo-field f3"><div class="atmo-orb o3"></div></div>
      </div>
      <div class="atmo-sweep"></div>
    `;
    document.body.prepend(root);
  }

  let geo = document.getElementById('atmo-geo');
  if (!geo) {
    geo = document.createElement('div');
    geo.id = 'atmo-geo';
    geo.setAttribute('aria-hidden', 'true');
    geo.innerHTML = SHAPES.map(
      s => `<div class="ag-node" data-depth="${s.d}" style="--x:${s.x};--y:${s.y}"><span class="ag-shape ${s.t}" style="--sz:${s.sz};--op:${s.op};--dur:${s.dur};--del:${s.del};--dx:${s.dx};--dy:${s.dy};--r0:${s.r0}"></span></div>`
    ).join('');
    root.after(geo);
  }

  let cursor = document.getElementById('atmo-cursor');
  if (!cursor) {
    cursor = document.createElement('div');
    cursor.id = 'atmo-cursor';
    cursor.className = 'atmo-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    geo.after(cursor);
  }

  let grain = document.getElementById('atmo-grain');
  if (!grain) {
    grain = document.createElement('div');
    grain.id = 'atmo-grain';
    grain.className = 'atmo-grain';
    grain.setAttribute('aria-hidden', 'true');
    cursor.after(grain);
  }

  return { root, geo, cursor, grain };
}

export function destroyAtmosphere() {
  if (cleanupFn) {
    cleanupFn();
    cleanupFn = null;
  }
}

export function initAtmosphere() {
  if (typeof document === 'undefined') return;
  destroyAtmosphere();

  const { geo, cursor } = ensureAtmosphereDOM();
  const nodes = [...geo.querySelectorAll('.ag-node')];
  const nodeMeta = nodes.map((el, idx) => ({
    el,
    depth: parseFloat(el.dataset.depth || '0.7'),
    dir: idx % 2 === 0 ? 1 : -1,
  }));

  const reduceMql = matchMedia('(prefers-reduced-motion: reduce)');
  if (reduceMql.matches) {
    const onMotionChange = () => initAtmosphere();
    reduceMql.addEventListener('change', onMotionChange, { once: true });
    cleanupFn = () => reduceMql.removeEventListener('change', onMotionChange);
    return;
  }

  // Shared state for cursor + scroll geometric offset so transforms compose cleanly
  const state = { scrollShift: 0, scrollRot: 0 };
  let tx = innerWidth * 0.5;
  let ty = innerHeight * 0.45;
  let cx = tx;
  let cy = ty;
  let px = 0;
  let py = 0;
  let rafId = 0;
  let cursorVisible = false;

  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;

  function applyNodeTransforms() {
    const nx = (cx / Math.max(innerWidth, 1) - 0.5) * 2;
    const ny = (cy / Math.max(innerHeight, 1) - 0.5) * 2;
    px = nx;
    py = ny;
    for (let i = 0; i < nodeMeta.length; i++) {
      const m = nodeMeta[i];
      const ox = (finePointer && innerWidth > 900 ? px * m.depth * 18 : 0);
      const oy = (finePointer && innerWidth > 900 ? py * m.depth * 14 : 0) + state.scrollShift * m.depth * m.dir;
      const rot = state.scrollRot * m.dir * m.depth;
      m.el.style.transform = `translate3d(${ox.toFixed(2)}px, ${oy.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`;
    }
  }

  function tick() {
    cx += (tx - cx) * 0.085;
    cy += (ty - cy) * 0.085;
    cursor.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
    applyNodeTransforms();

    if (Math.hypot(tx - cx, ty - cy) > 0.35) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  }

  function onPointerMove(e) {
    if (innerWidth <= 900) return;
    tx = e.clientX;
    ty = e.clientY;
    if (!cursorVisible) {
      cursorVisible = true;
      cursor.classList.add('active');
    }
    if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function onPointerLeave() {
    cursorVisible = false;
    cursor.classList.remove('active');
  }

  if (finePointer) {
    addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave, { passive: true });
  }

  // GSAP ScrollTrigger chapter-driven atmospheric transitions (reversible, no scroll hijacking)
  let gsapCtx = null;
  if (window.gsap && window.ScrollTrigger) {
    const gsap = window.gsap;
    gsap.registerPlugin(window.ScrollTrigger);

    gsapCtx = gsap.context(() => {
      // Global subtle geometric drift across entire document scroll
      gsap.to(state, {
        scrollShift: -75,
        scrollRot: 22,
        ease: 'none',
        onUpdate: applyNodeTransforms,
        scrollTrigger: {
          start: 0,
          end: 'max',
          scrub: 1.1,
        },
      });

      const chapters = [
        { id: '#about',         f1: { xPercent: 10,  yPercent: 6,  scale: 1.05, opacity: 0.92 }, f2: { xPercent: 18,  yPercent: 4,  opacity: 0.95 }, f3: { xPercent: -6,  yPercent: -4, opacity: 0.85 }, geoOp: 1 },
        { id: '#projects',      f1: { xPercent: -8,  yPercent: 12, scale: 1.10, opacity: 0.80 }, f2: { xPercent: -10, yPercent: 10, opacity: 0.55 }, f3: { xPercent: 8,   yPercent: -8, opacity: 0.90 }, geoOp: 0.85 },
        { id: '#collaborators', f1: { xPercent: 6,   yPercent: -4, scale: 1.14, opacity: 1.00 }, f2: { xPercent: 8,   yPercent: -6, opacity: 0.72 }, f3: { xPercent: -10, yPercent: 6,  opacity: 1.00 }, geoOp: 0.95 },
        { id: '#journey',       f1: { xPercent: -12, yPercent: 8,  scale: 1.04, opacity: 0.86 }, f2: { xPercent: -22, yPercent: -8, opacity: 0.88 }, f3: { xPercent: 6,   yPercent: 0,  opacity: 0.85 }, geoOp: 0.90 },
        { id: '#ach',           f1: { xPercent: 4,   yPercent: 0,  scale: 1.12, opacity: 0.94 }, f2: { xPercent: 0,   yPercent: 6,  opacity: 0.78 }, f3: { xPercent: -4,  yPercent: -6, opacity: 0.92 }, geoOp: 0.80 },
        { id: '#tech',          f1: { xPercent: 0,   yPercent: -8, scale: 0.96, opacity: 0.72 }, f2: { xPercent: 0,   yPercent: 0,  opacity: 1.00 }, f3: { xPercent: 4,   yPercent: 8,  opacity: 0.75 }, geoOp: 0.35 },
        { id: '#contact',       f1: { xPercent: -8,  yPercent: 4,  scale: 1.08, opacity: 0.95 }, f2: { xPercent: 20,  yPercent: 2,  opacity: 0.92 }, f3: { xPercent: -8,  yPercent: -4, opacity: 0.95 }, geoOp: 0.85 },
      ];

      let prev = {
        f1: { xPercent: 0, yPercent: 0, scale: 1, opacity: 1 },
        f2: { xPercent: 0, yPercent: 0, opacity: 1 },
        f3: { xPercent: 0, yPercent: 0, opacity: 1 },
        geoOp: 1,
      };

      chapters.forEach(ch => {
        const el = document.querySelector(ch.id);
        if (!el) return;

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: el,
            start: 'top bottom',
            end: 'top 30%',
            scrub: 1.1,
          },
        });

        tl.fromTo('.atmo-field.f1', prev.f1, { ...ch.f1, ease: 'none', immediateRender: false }, 0)
          .fromTo('.atmo-field.f2', prev.f2, { ...ch.f2, ease: 'none', immediateRender: false }, 0)
          .fromTo('.atmo-field.f3', prev.f3, { ...ch.f3, ease: 'none', immediateRender: false }, 0)
          .fromTo('#atmo-geo', { opacity: prev.geoOp }, { opacity: ch.geoOp, ease: 'none', immediateRender: false }, 0);

        prev = { f1: ch.f1, f2: ch.f2, f3: ch.f3, geoOp: ch.geoOp };
      });
    });
  }

  const onMotionChange = () => initAtmosphere();
  reduceMql.addEventListener('change', onMotionChange);

  cleanupFn = () => {
    if (rafId) cancelAnimationFrame(rafId);
    if (finePointer) {
      removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
    }
    reduceMql.removeEventListener('change', onMotionChange);
    if (gsapCtx) gsapCtx.revert();
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initAtmosphere(), { once: true });
  } else {
    initAtmosphere();
  }
}
