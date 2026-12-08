const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// Project data. n: name, d: description, t: tech stack, s: status,
// repo: verified public GitHub URL (null if none), live: verified live URL (null if not deployed),
// img: verified WebP thumbnail path (null if pending), screens: modal gallery captures,
// team: team project, award: recognition.
const P = [
  {
    n: 'PrivacyLens',
    d: 'A privacy assessment platform with an AI-powered privacy advisor.',
    t: ['React', 'Vite', 'Tailwind CSS', 'Gemini API', 'Cloudflare Workers'],
    s: 'Working Prototype',
    repo: 'https://github.com/Niladri21/PrivacyLens',
    live: 'https://niladri21.github.io/PrivacyLens/',
    img: 'assets/images/projects/privacylens-dashboard.webp',
    imgAlt: 'PrivacyLens Privacy Overview dashboard displaying privacy score, domain chart and recommendations',
    screens: [
      { src: 'assets/images/projects/privacylens-dashboard.webp', label: 'Dashboard' },
      { src: 'assets/images/projects/privacylens-advisor.webp', label: 'AI Advisor' }
    ]
  },
  {
    n: 'GreenOps',
    c: 'Cloud Computing · DevOps · Sustainability',
    d: 'A cloud sustainability and resource optimization platform designed to monitor infrastructure utilization, identify resource inefficiencies, and provide actionable optimization recommendations to reduce infrastructure costs and environmental impact.',
    t: ['React', 'Vite', 'Tailwind CSS', 'Python', 'FastAPI', 'PostgreSQL', 'NumPy', 'Pandas', 'Scikit-learn', 'AWS'],
    s: 'Working Prototype',
    repo: 'https://github.com/Niladri21/GreenOps',
    live: 'https://niladri21.github.io/GreenOps/',
    img: 'assets/images/projects/greenops-dashboard.webp',
    imgAlt: 'GreenOps Overview Dashboard showing fleet telemetry summary, energy consumption, carbon emissions and infrastructure performance charts',
    screens: [
      { src: 'assets/images/projects/greenops-dashboard.webp', label: 'Overview' },
      { src: 'assets/images/projects/greenops-sustainability.webp', label: 'Sustainability' }
    ],
    team: true
  },
  {
    n: 'Focul',
    d: 'A personal routine and productivity tracking application.',
    t: ['Firebase'],
    s: 'Working Prototype',
    repo: null,
    live: 'https://focul-xi.vercel.app/',
    img: 'assets/images/projects/focul-workspace.webp',
    imgAlt: 'Focul Liquid Glass Workspace showing intentions, time blocker, success rate and calendar',
    screens: [
      { src: 'assets/images/projects/focul-workspace.webp', label: 'Workspace' },
      { src: 'assets/images/projects/focul-entry.webp', label: 'Strategic Entry' }
    ]
  },
  {
    n: 'NLAMS-1',
    d: 'National Land Acquisition & Management System: a GIS-enabled land acquisition and management platform.',
    t: ['React 19', 'Vite', 'Tailwind CSS v4', 'Framer Motion', 'React Leaflet', 'Recharts'],
    s: 'Working Prototype',
    repo: 'https://github.com/Niladri21/NLAMS-1',
    live: 'https://niladri21.github.io/NLAMS-1/',
    img: 'assets/images/projects/nlams1-gis-map.webp',
    imgAlt: 'NLAMS-1 interactive GIS Land Map and cadastral parcel demo powered by React Leaflet',
    screens: [
      { src: 'assets/images/projects/nlams1-gis-map.webp', label: 'GIS Land Map' },
      { src: 'assets/images/projects/nlams1-landing.webp', label: 'Portal Home' },
      { src: 'assets/images/projects/nlams1-transparency.webp', label: 'Transparency' }
    ]
  },
  {
    n: 'Udyog Sathi',
    d: 'A B2B SaaS platform for informal hiring.',
    t: ['B2B SaaS'],
    s: 'Working Prototype',
    repo: null,
    live: 'https://coderwizavik.github.io/UdyogSathi/',
    img: 'assets/images/projects/udyogsathi-landing.webp',
    imgAlt: 'UdyogSathi informal hiring marketplace landing page',
    screens: [
      { src: 'assets/images/projects/udyogsathi-landing.webp', label: 'Landing Page' },
      { src: 'assets/images/projects/udyogsathi-marketplace.webp', label: 'Job Marketplace' }
    ],
    award: 'JIS IdeaJam 2026 — 3rd Place'
  },
  {
    n: 'Smart Rider Assistance Helmet',
    d: 'An IoT-based safety project.',
    t: ['IoT', 'Hardware', 'Safety'],
    s: null,
    repo: null,
    live: null,
    img: null,
    screens: []
  }
];

const escP = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const projectMeta = p => [
  p.s ? `<span class="pstatus">${escP(p.s)}</span>` : '',
  p.c ? `<span class="pmeta">${escP(p.c)}</span>` : '',
  p.team ? '<span class="pmeta">Team project</span>' : '',
  p.award ? `<span class="pmeta paward">${escP(p.award)}</span>` : ''
].join('');

let cur = 0;
$('#pgrid').innerHTML = P.map((p, i) => `
  <article class="pc rv">
    <div class="pv pv${i + 1}${p.img ? ' has-img' : ''}"><div>${
      p.img
        ? `<img src="${escP(p.img)}" alt="${escP(p.imgAlt || p.n)}" width="1440" height="900" loading="lazy" decoding="async">`
        : ''
    }</div></div>
    <div class="pb">
      <span class="mono">Project ${i + 1}</span>
      <div class="pmetas">${projectMeta(p)}</div>
      <h3>${escP(p.n)}</h3>
      <p>${escP(p.d)}</p>
      <div class="tags">${p.t.map(x => `<span>${escP(x)}</span>`).join('')}</div>
      <div class="pactions">
        <button data-p="${i}">View project</button>
        ${p.live ? `<a class="prepo" href="${escP(p.live)}" target="_blank" rel="noopener">Live demo ↗</a>` : ''}
        ${p.repo ? `<a class="prepo" href="${escP(p.repo)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
      </div>
    </div>
  </article>
`).join('');

const gcEl = $('#gc');
if (gcEl) gcEl.textContent = `1 / ${P.length}`;

function openP(i) {
  cur = (i + P.length) % P.length;
  const p = P[cur];
  $('#mi').textContent = `Project ${cur + 1} of ${P.length}`;
  $('#mt').textContent = p.n;
  $('#md').textContent = p.d;
  $('#ms').innerHTML = projectMeta(p);
  $('#mg').innerHTML = p.t.map(x => `<span>${escP(x)}</span>`).join('');

  const shots = $('#mshots');
  const note = $('#mnote');
  if (p.screens && p.screens.length) {
    shots.innerHTML = `
      <div class="mshot-stage"><img id="mshot-img" src="${escP(p.screens[0].src)}" alt="${escP(p.n + ' — ' + p.screens[0].label)}" width="1440" height="900" decoding="async"></div>
      ${p.screens.length > 1 ? `<div class="mshot-tabs">${p.screens.map((s, si) => `<button type="button" class="mono${si === 0 ? ' on' : ''}" data-si="${si}">${escP(s.label)}</button>`).join('')}</div>` : ''}
    `;
    shots.querySelectorAll('[data-si]').forEach(btn => {
      btn.onclick = () => {
        const s = p.screens[+btn.dataset.si];
        const im = $('#mshot-img');
        if (im && s) {
          im.src = s.src;
          im.alt = `${p.n} — ${s.label}`;
        }
        shots.querySelectorAll('[data-si]').forEach(b => b.classList.toggle('on', b === btn));
      };
    });
    if (note) note.style.display = 'none';
  } else {
    shots.innerHTML = '';
    if (note) note.style.display = '';
  }

  const liveLink = $('#mlive');
  if (liveLink) {
    if (p.live) {
      liveLink.href = p.live;
      liveLink.style.display = '';
    } else {
      liveLink.style.display = 'none';
    }
  }

  const link = $('#mlink');
  if (p.repo) {
    link.href = p.repo;
    link.textContent = 'View repository';
    link.classList.toggle('f', !p.live);
  } else {
    link.href = 'https://github.com/Niladri21';
    link.textContent = 'See GitHub profile';
    link.classList.toggle('f', !p.live);
  }
  $('#modal').classList.add('open');
}

$$('[data-p]').forEach(b => b.onclick = () => openP(+b.dataset.p));
$$('[data-open]').forEach(a => a.addEventListener('click', () => setTimeout(() => openP(+a.dataset.open), 700)));
$('#mc').onclick = () => $('#modal').classList.remove('open');
$('#mp').onclick = () => openP(cur - 1);
$('#mn').onclick = () => openP(cur + 1);
$('#modal').onclick = e => {
  if (e.target.id === 'modal') e.target.classList.remove('open');
};
addEventListener('keydown', e => {
  if (e.key === 'Escape') $('#modal').classList.remove('open');
});

// QR placeholder
$('#qr').innerHTML = Array.from({ length: 81 }, (_, i) => {
  const r = Math.floor(i / 9), c = i % 9;
  const f = (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3);
  return `<i class="${(f ? (r % 2 || c % 2 ? 0 : 1) : ((i * 7 + r * 3) % 3 === 0)) ? '' : 'o'}"></i>`;
}).join('');

// theme
const root = document.documentElement;
function setTheme(t, save) {
  root.dataset.theme = t;
  if (save) {
    try { localStorage.setItem('nd-theme', t); } catch (e) { }
  }
  const b = $('#theme'), d = t === 'dark';
  b.textContent = d ? '☀' : '☾';
  b.setAttribute('aria-label', d ? 'Switch to light theme' : 'Switch to dark theme');
}
setTheme(root.dataset.theme === 'light' ? 'light' : 'dark', false);
$('#theme').onclick = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);

// menu
$('#burger').onclick = () => $('#menu').classList.toggle('open');
$$('#menu a').forEach(a => a.onclick = () => $('#menu').classList.remove('open'));

// toast
function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('on');
  setTimeout(() => t.classList.remove('on'), 2800);
}

// CV download confirmation + subtle GSAP hover motion
$$('.cv-btn').forEach(btn => {
  btn.addEventListener('click', () => toast('Downloading Niladri_Choudhury_CV.pdf…'));
  const ic = btn.querySelector('.cv-ic');
  if (!ic || !window.gsap || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  btn.addEventListener('pointerenter', () => {
    gsap.to(btn, { y: -2, duration: .25, ease: 'power2.out', overwrite: 'auto' });
    gsap.to(ic, { y: 3, duration: .25, ease: 'power2.out', overwrite: 'auto' });
  });
  btn.addEventListener('pointerleave', () => {
    gsap.to(btn, { y: 0, duration: .3, ease: 'power2.out', overwrite: 'auto' });
    gsap.to(ic, { y: 0, duration: .3, ease: 'power2.out', overwrite: 'auto' });
  });
});

// form
$('#form').onsubmit = e => {
  e.preventDefault();
  $('#fm').textContent = `Thanks, ${$('#fn').value.trim()}. Demo only: message not sent.`;
  e.target.reset();
};

// dots
const ids = ['hero', 'about', 'projects', 'collaborators', 'journey', 'ach', 'tech', 'contact'];
const names = ['Identity', 'About', 'Projects', 'Collaborators', 'Journey', 'Achievements', 'Technology', 'Contact'];
$('#dots').innerHTML = ids.map((id, i) => `<a href="#${id}" aria-label="${names[i]}"><span>${names[i]}</span></a>`).join('');
$('#top').onclick = () => scrollTo({ top: 0, behavior: 'smooth' });

// card tilt
const card = $('#card');
card.addEventListener('pointermove', e => {
  const r = card.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  card.style.transform = `rotateY(${(x - .5) * 28}deg) rotateX(${(.5 - y) * 28}deg)`;
  card.style.setProperty('--mx', x * 100 + '%');
  card.style.setProperty('--my', y * 100 + '%');
});
card.addEventListener('pointerleave', () => { card.style.transform = ''; });

// scroll & section-progress indicator
const rm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const secNum = $('#sec-num');
const secName = $('#sec-name');
const secFill = $('#sec-fill');

function updateScrollUI() {
  const h = document.documentElement;
  const maxY = Math.max(1, h.scrollHeight - innerHeight);
  const p = Math.min(1, Math.max(0, scrollY / maxY));
  $('#prog').style.transform = `scaleX(${p})`;
  $('#top').classList.toggle('on', scrollY > 600);

  const probe = innerHeight * 0.45;
  let activeIdx = 0;
  let activeProg = 0;

  ids.forEach((id, i) => {
    const s = $('#' + id);
    if (!s) return;
    const boxEl = s.parentElement && s.parentElement.classList.contains('pin-spacer') ? s.parentElement : s;
    const r = boxEl.getBoundingClientRect();
    const isOn = r.top <= probe && r.bottom > probe;
    if (isOn) {
      activeIdx = i;
      const span = Math.max(1, r.height);
      activeProg = Math.min(1, Math.max(0, (probe - r.top) / span));
    } else if (i === ids.length - 1 && r.top <= probe) {
      activeIdx = i;
      activeProg = 1;
    }
    if ($('#dots').children[i]) {
      $('#dots').children[i].classList.toggle('on', isOn);
    }
  });

  if (secNum) secNum.textContent = `${String(activeIdx + 1).padStart(2, '0')} / ${String(ids.length).padStart(2, '0')}`;
  if (secName) secName.textContent = names[activeIdx];
  if (secFill) secFill.style.transform = `scaleX(${activeProg})`;
}

addEventListener('scroll', updateScrollUI, { passive: true });
addEventListener('resize', updateScrollUI, { passive: true });
updateScrollUI();

if (false) {
  gsap.registerPlugin(ScrollTrigger);
  const S = [{ x: 0, y: 0, s: 1, ry: 0, o: 1 }, { x: 26, y: 0, s: .62, ry: -16, o: 1 }, { x: 42, y: -34, s: .3, ry: -28, o: .9 }, { x: -42, y: -34, s: .3, ry: 28, o: .9 }, { x: 0, y: 0, s: 1.5, ry: 0, o: .08 }, { x: 0, y: 0, s: 1.9, ry: 180, o: .1 }, { x: 27, y: 0, s: .7, ry: 360, o: 1 }];
  const cv = o => ({ x: o.x + 'vw', y: o.y + 'vh', scale: o.s, rotationY: o.ry, opacity: o.o });
  gsap.matchMedia().add('(min-width:901px)', () => {
    for (let i = 1; i < 7; i++) gsap.fromTo('#stage', cv(S[i - 1]), { ...cv(S[i]), ease: 'none', immediateRender: false, scrollTrigger: { trigger: '#' + ids[i], start: 'top bottom', end: 'top 25%', scrub: .6 } });
    gsap.to('.word', { yPercent: -60, scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('#glow', { backgroundPosition: '0 -200px', scrollTrigger: { scrub: true } });
  });
  $$('.rv').forEach(el => gsap.from(el, { y: 50, opacity: 0, duration: .9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 88%', toggleActions: 'play none none reverse' } }));
  gsap.from('#hero h1,#hero p,.panel-r>*', { y: 30, opacity: 0, stagger: .08, duration: 1, ease: 'power3.out' });
}

(function () {
  if (!window.gsap || !window.ScrollTrigger || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  gsap.registerPlugin(ScrollTrigger);

  $('.word').innerHTML = [...'Portfolio'].map(c => '<b>' + c + '</b>').join('');
  $$('h2.big').forEach(h => {
    h.innerHTML = h.textContent.trim().split(/\s+/).map(w => '<span class="w"><span>' + w + '</span></span>').join(' ');
    gsap.from(h.querySelectorAll('.w>span'), {
      yPercent: 115,
      rotate: 4,
      stagger: .07,
      duration: 1.1,
      ease: 'power4.out',
      scrollTrigger: { trigger: h, start: 'top 85%', toggleActions: 'play none none reverse' }
    });
  });

  $$('.rv').filter(e => !e.closest('.tl') && !e.classList.contains('cert') && !e.classList.contains('pc')).forEach(el => {
    gsap.from(el, {
      y: 40,
      autoAlpha: 0,
      duration: .9,
      ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 88%', toggleActions: 'play none none reverse' }
    });
  });

  gsap.from('#hero h1,#hero p,.panel-r>*', { y: 30, autoAlpha: 0, stagger: .08, duration: 1, ease: 'power3.out' });
  gsap.from('#card', { autoAlpha: 0, duration: 1.2 });
  gsap.from('footer span', { autoAlpha: 0, y: 30, stagger: .2, scrollTrigger: { trigger: 'footer', start: 'top 98%' } });

  gsap.matchMedia().add('(min-width:901px)', () => {
    const track = $('#pgrid');
    const ps = $$('#pgrid .pc');
    const n = ps.length;
    const dist = () => track.scrollWidth - innerWidth + innerWidth * .06;
    const tw = gsap.to(track, {
      x: () => -dist(),
      ease: 'none',
      scrollTrigger: {
        trigger: '#projects',
        start: 'top top',
        end: () => '+=' + dist(),
        pin: true,
        scrub: .6,
        invalidateOnRefresh: true,
        onUpdate: s => { $('#gc').textContent = (Math.round(s.progress * (n - 1)) + 1) + ' / ' + n; }
      }
    });
    const st = tw.scrollTrigger;
    const idx = () => Math.round(st.progress * (n - 1));
    const go = i => scrollTo({ top: st.start + (i / (n - 1)) * (st.end - st.start), behavior: 'smooth' });
    $('#gp').onclick = () => go(Math.max(0, idx() - 1));
    $('#gn').onclick = () => go(Math.min(n - 1, idx() + 1));

    ps.forEach(p => {
      const o = { ease: 'none', scrollTrigger: { trigger: p, containerAnimation: tw, start: 'left right', end: 'right left', scrub: true } };
      gsap.fromTo(p.querySelector('.pv>div'), { xPercent: -12 }, { xPercent: 12, ...o });
      gsap.fromTo(p.querySelector('h3'), { x: 120 }, { x: -120, ...o });
      gsap.fromTo(p.querySelector('.pb p'), { x: 60 }, { x: -60, ...o });
    });

    // card scenes
    const S = [
      { x: 0, y: 0, s: 1, ry: 0, rx: 0, o: 1 },
      { x: 26, y: 0, s: .95, ry: -14, rx: 0, o: 1 },
      { x: 0, y: 0, s: 1.3, ry: 0, rx: 12, o: 0 },
      { x: 0, y: 0, s: 1.1, ry: 0, rx: 0, o: 0 },
      { x: -40, y: -30, s: .3, ry: 28, rx: 0, o: .9 },
      { x: 0, y: 0, s: 1.5, ry: 0, rx: 0, o: .08 },
      { x: 0, y: 0, s: 1.9, ry: 360, rx: 0, o: .1 },
      { x: 24, y: 4, s: .88, ry: 540, rx: 0, o: 1 }
    ];
    const cv = o => ({ x: o.x + 'vw', y: o.y + 'vh', scale: o.s, rotationY: o.ry, rotationX: o.rx, autoAlpha: o.o, transformPerspective: 1400 });
    gsap.set('#stage', cv(S[0]));

    const inn = { 1: 'pf', 2: 'pj', 5: 'aw', 6: 'tc' };
    const out = { 2: 'pf', 3: 'pj', 6: 'aw', 7: 'tc' };
    const hid = 'inset(100% 0 0 0)';
    const full = 'inset(0% 0 0 0)';
    const gone = 'inset(0 0 100% 0)';
    const pol = a => 'polygon(' + a[0] + '% 0,' + a[1] + '% 0,' + a[2] + '% 100%,' + a[3] + '% 100%)';

    for (let i = 1; i < ids.length; i++) {
      const tl = gsap.timeline({ scrollTrigger: { trigger: '#' + ids[i], start: 'top bottom', end: 'top 25%', scrub: .6 } });
      tl.fromTo('#stage', cv(S[i - 1]), { ...cv(S[i]), ease: 'none', immediateRender: false }, 0);
      if (inn[i]) tl.fromTo('.ml.' + inn[i], { clipPath: hid }, { clipPath: full, ease: 'none', immediateRender: false }, .2);
      if (out[i]) tl.fromTo('.ml.' + out[i], { clipPath: full }, { clipPath: gone, ease: 'none', immediateRender: false }, .1);
      gsap.fromTo('#curtain', { clipPath: pol([-130, -30, -60, -160]) }, { clipPath: pol([130, 230, 200, 100]), ease: 'none', immediateRender: false, scrollTrigger: { trigger: '#' + ids[i], start: 'top 85%', end: 'top 15%', scrub: .5 } });
    }

    // typography takeover, parallax
    gsap.to('.word b', { z: 500, autoAlpha: 0, y: -60, stagger: .05, ease: 'none', scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom 30%', scrub: true } });
    gsap.to('#glow', { backgroundPositionY: '-300px', ease: 'none', scrollTrigger: { scrub: true, start: 0, end: 'max' } });

    ids.slice(1).forEach((id, i) => {
      const d = document.createElement('div');
      d.className = 'bgt';
      d.textContent = names[i + 1];
      $('#' + id).appendChild(d);
      gsap.fromTo(d, { yPercent: -15 }, { yPercent: 25, ease: 'none', scrollTrigger: { trigger: '#' + id, start: 'top bottom', end: 'bottom top', scrub: true } });
    });

    const pt = { ease: 'none', immediateRender: false };
    gsap.fromTo('#pt', { clipPath: 'polygon(0 0,0 0,-30% 100%,0 100%)' }, { clipPath: 'polygon(0 0,100% 0,100% 100%,0 100%)', ...pt, scrollTrigger: { trigger: '#pt', start: 'top 90%', end: 'top 55%', scrub: true } });
    gsap.fromTo('#pt', { clipPath: 'polygon(0 0,100% 0,100% 100%,0 100%)' }, { clipPath: 'polygon(100% 0,100% 0,100% 100%,60% 100%)', ...pt, scrollTrigger: { trigger: '#projects', start: 'top bottom', end: 'top 40%', scrub: true } });
    gsap.fromTo('#pt', { yPercent: -15 }, { yPercent: 15, ease: 'none', scrollTrigger: { trigger: '#pt', start: 'top bottom', end: 'bottom top', scrub: true } });

    // journey, achievements
    gsap.from('.tl li', { x: () => innerWidth * .35, scaleX: .3, autoAlpha: 0, transformOrigin: '0 50%', stagger: .12, ease: 'none', scrollTrigger: { trigger: '#journey', start: 'top 75%', end: 'top 15%', scrub: true } });
    gsap.from('.cert', { x: (i, _, list) => ((list.length - 1) / 2 - i) * 220, scale: .4, rotation: (i, _, list) => (i - (list.length - 1) / 2) * 8, autoAlpha: 0, clipPath: 'inset(0 50% 0 50%)', ease: 'none', scrollTrigger: { trigger: '#ach', start: 'top 75%', end: 'top 20%', scrub: true } });
    gsap.from('.aframe', { scaleX: 0, scaleY: .3, autoAlpha: 0, ease: 'none', scrollTrigger: { trigger: '#ach', start: 'top 80%', end: 'top 25%', scrub: true } });

    // technology interface + finale convergence
    const N = 14;
    const R = [...Array(N)].map(() => ({ x: (Math.random() - .5) * innerWidth, y: (Math.random() - .5) * innerHeight, r: Math.random() * 180 }));
    $('#geo').innerHTML = '<i></i>'.repeat(N);
    const gi = $$('#geo i');
    const rad = Math.min(innerWidth, innerHeight) * .34;
    gsap.fromTo(gi,
      { x: i => R[i].x, y: i => R[i].y, rotation: i => R[i].r, scale: .4, opacity: 0 },
      { x: i => Math.cos(i / N * 6.283) * rad * 1.5, y: i => Math.sin(i / N * 6.283) * rad, rotation: i => i * 15, scale: 1, opacity: .55, stagger: { each: .02, from: 'random' }, ease: 'none', immediateRender: false, scrollTrigger: { trigger: '#tech', start: 'top bottom', end: 'top 30%', scrub: true, invalidateOnRefresh: true } }
    );
    gsap.fromTo(gi,
      { x: i => Math.cos(i / N * 6.283) * rad * 1.5, y: i => Math.sin(i / N * 6.283) * rad, rotation: i => i * 15, scale: 1, opacity: .55 },
      { x: () => innerWidth * .27, y: 0, rotation: 360, scale: 0, opacity: 0, ease: 'none', immediateRender: false, scrollTrigger: { trigger: '#contact', start: 'top bottom', end: 'top 30%', scrub: true, invalidateOnRefresh: true } }
    );
  });
})();
