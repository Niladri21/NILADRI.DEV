// GSAP ScrollTrigger animations for People Behind the Builds
export function initCollaboratorAnimations() {
  if (!window.gsap || !window.ScrollTrigger || matchMedia('(prefers-reduced-motion:reduce)').matches) {
    return;
  }
  const gsap = window.gsap;

  gsap.matchMedia().add('(min-width:901px)', () => {
    const cards = document.querySelectorAll('#collab-grid .collab-card');
    if (cards.length) {
      gsap.from(cards, {
        y: 50,
        autoAlpha: 0,
        stagger: 0.1,
        duration: 0.85,
        ease: 'power3.out',
        clearProps: 'transform',
        scrollTrigger: {
          trigger: '#collab-grid',
          start: 'top 84%',
          toggleActions: 'play none none reverse',
        },
      });
    }

    const spot = document.querySelector('#collab-spotlight .collab-spotlight');
    if (spot) {
      gsap.from(spot, {
        y: 36,
        autoAlpha: 0,
        duration: 1,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: spot,
          start: 'top 85%',
          toggleActions: 'play none none reverse',
        },
      });
    }
  });

  if (window.ScrollTrigger) {
    window.ScrollTrigger.refresh();
  }
}

export function attachCardTilt(container) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  container.querySelectorAll('.collab-card').forEach(card => {
    card.addEventListener('pointermove', e => {
      if (innerWidth <= 900) return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      card.style.transform = `perspective(900px) rotateY(${(x - 0.5) * 8}deg) rotateX(${(0.5 - y) * 8}deg) translateY(-4px)`;
    });
    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  });
}
