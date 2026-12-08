import { fetchCollaboratorBySlug } from './services/collaboratorService.js';

const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// Wire theme toggle
const root = document.documentElement;
function setTheme(t, save) {
  root.dataset.theme = t;
  if (save) {
    try { localStorage.setItem('nd-theme', t); } catch {}
  }
  const b = document.getElementById('theme');
  if (b) {
    const d = t === 'dark';
    b.textContent = d ? '☀' : '☾';
    b.setAttribute('aria-label', d ? 'Switch to light theme' : 'Switch to dark theme');
  }
}
setTheme(root.dataset.theme === 'light' ? 'light' : 'dark', false);
document.getElementById('theme')?.addEventListener('click', () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
});

function getSlug() {
  const params = new URLSearchParams(location.search);
  if (params.get('slug')) return params.get('slug');
  const m = location.pathname.match(/\/collaborators\/([^/]+)$/);
  return m ? decodeURIComponent(m[1]) : '';
}

function updateMeta(c) {
  document.title = `${c.full_name} — People Behind the Builds | NILADRI.DEV`;
  const desc = `${c.professional_role}${c.bio ? ' — ' + c.bio : ''}`;
  document.querySelector('meta[name="description"]')?.setAttribute('content', desc);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
  document.querySelector('meta[property="og:description"]')?.setAttribute('content', desc);
}

async function init() {
  const host = document.getElementById('profile-root');
  if (!host) return;
  const slug = getSlug();

  if (!slug) {
    host.innerHTML = `
      <div class="collab-state">
        <h1 style="font-size:3rem;margin-bottom:12px">Collaborator not found.</h1>
        <p class="mono">No collaborator slug was provided.</p>
        <a class="btn f" href="/#collaborators" style="margin-top:20px">Return to gallery</a>
      </div>
    `;
    return;
  }

  host.innerHTML = '<div class="collab-state mono" role="status">Loading collaborator profile...</div>';

  try {
    const { data: c } = await fetchCollaboratorBySlug(slug);
    if (!c) {
      host.innerHTML = `
        <div class="collab-state">
          <h1 style="font-size:3rem;margin-bottom:12px">Collaborator not found.</h1>
          <p class="mono">This profile may be unpublished, archived, or does not exist.</p>
          <a class="btn f" href="/#collaborators" style="margin-top:20px">Return to gallery</a>
        </div>
      `;
      return;
    }

    updateMeta(c);
    const initials = String(c.full_name || 'N').split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('');

    host.innerHTML = `
      <article class="collab-spotlight" style="grid-template-columns:minmax(260px,.85fr) 1.35fr">
        <div class="spot-portrait">
          ${c.avatar_url
            ? `<img src="${esc(c.avatar_url)}" alt="${esc(c.full_name)}" loading="lazy">`
            : `<div class="spot-fallback" aria-hidden="true">${esc(initials)}</div>`}
        </div>
        <div class="spot-body">
          <span class="mono" style="color:var(--lime)">${esc(c.professional_role)}</span>
          <h1 style="font-size:clamp(2.8rem,5vw,4.6rem)">${esc(c.full_name)}</h1>
          ${c.location ? `<span class="mono">${esc(c.location)}</span>` : ''}
          ${c.bio ? `<p class="cc-bio" style="font-size:1.05rem">${esc(c.bio)}</p>` : ''}
          <div class="spot-links">
            ${c.portfolio_url ? `<a href="${esc(c.portfolio_url)}" target="_blank" rel="noopener">Portfolio ↗</a>` : ''}
            ${c.github_url ? `<a href="${esc(c.github_url)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
            ${c.linkedin_url ? `<a href="${esc(c.linkedin_url)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ''}
          </div>
        </div>
      </article>

      ${(c.projects && c.projects.length) ? `
        <section style="min-height:0;padding:24px 0">
          <span class="mono">ASSOCIATED PROJECTS</span>
          <div class="pgrid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-top:16px">
            ${c.projects.map(p => `
              <div class="pc" style="padding:22px">
                <span class="mono" style="color:var(--lime)">${esc(p.role || 'Collaborator')}</span>
                <h3 style="font-size:2rem;margin:8px 0">${esc(p.name)}</h3>
                ${p.description ? `<p style="color:var(--mut)">${esc(p.description)}</p>` : ''}
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <section style="min-height:0;padding:24px 0">
        <span class="mono">APPROVED TESTIMONIALS</span>
        ${(c.testimonials && c.testimonials.length) ? c.testimonials.map(t => `
          <blockquote class="spot-quote" style="margin-top:18px;font-size:clamp(1.5rem,2.6vw,2.2rem)">
            “${esc(t.review_text)}”
            ${t.project_name ? `<footer style="border:0;padding:8px 0 0;font-style:normal" class="mono">— On ${esc(t.project_name)}</footer>` : ''}
          </blockquote>
        `).join('') : '<p class="mono" style="margin-top:14px;color:var(--mut)">No approved testimonials yet.</p>'}
      </section>
    `;
  } catch (err) {
    host.innerHTML = `
      <div class="collab-state" role="alert">
        <p class="mono">Error loading profile: ${esc(err.message)}</p>
        <div style="margin-top:16px">
          <button class="btn f" id="profile-retry" type="button">Retry</button>
          <a class="btn" href="/#collaborators">Return to gallery</a>
        </div>
      </div>
    `;
    document.getElementById('profile-retry')?.addEventListener('click', init);
  }
}

init();
