// Public Collaborators Gallery, Spotlight & Testimonial Submission System (Live Supabase)
import { COLLABORATOR_CONFIG } from './data/collaboratorConfig.js';
import {
  fetchPublishedCollaborators,
  fetchPublishedProjects,
  filterCollaborators,
} from './services/collaboratorService.js';
import { fetchActiveSpotlight } from './services/spotlightService.js';
import {
  submitTestimonial,
  validateAvatarFile,
  validateSubmission,
} from './services/submissionService.js';
import { attachCardTilt, initCollaboratorAnimations } from './animations/collaboratorAnimations.js';

const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

let allCollaborators = [];
let allProjects = [];
let filters = { search: '', role: '', project: '' };
let openSubmissionModalFn = null;

function initials(name) {
  return String(name || 'N')
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() || '')
    .join('');
}

function renderSpotlight(spot) {
  const host = document.getElementById('collab-spotlight');
  if (!host) return;
  if (!spot || !spot.collaborator) {
    host.innerHTML = '';
    return;
  }
  const c = spot.collaborator;
  const quote = c.testimonials?.[0]?.review_text || spot.description || '';
  const project = c.projects?.[0]?.name || '';
  const profileHref = `/collaborator.html?slug=${encodeURIComponent(c.slug)}`;

  host.innerHTML = `
    <article class="collab-spotlight" aria-label="Collaborator Spotlight">
      <div class="spot-portrait">
        ${c.avatar_url
          ? `<img src="${esc(c.avatar_url)}" alt="${esc(c.full_name)}" loading="lazy">`
          : `<div class="spot-fallback" aria-hidden="true">${esc(initials(c.full_name))}</div>`}
        <span class="cc-badge">SPOTLIGHT</span>
      </div>
      <div class="spot-body">
        <span class="mono" style="color:var(--lime)">${esc(spot.title || 'FEATURED COLLABORATOR')}</span>
        <h3>${esc(c.full_name)}</h3>
        <span class="mono">${esc(c.professional_role)}${project ? ' · ' + esc(project) : ''}</span>
        ${c.bio ? `<p class="cc-bio">${esc(c.bio)}</p>` : ''}
        ${quote ? `<blockquote class="spot-quote">“${esc(quote)}”</blockquote>` : ''}
        <div class="spot-links">
          ${c.portfolio_url ? `<a href="${esc(c.portfolio_url)}" target="_blank" rel="noopener">Portfolio ↗</a>` : ''}
          ${c.github_url ? `<a href="${esc(c.github_url)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
          ${c.linkedin_url ? `<a href="${esc(c.linkedin_url)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ''}
          <a href="${profileHref}" style="color:var(--lime)">Full profile →</a>
        </div>
      </div>
    </article>
  `;
}

function renderGallery() {
  const grid = document.getElementById('collab-grid');
  const controls = document.getElementById('collab-controls');
  if (!grid) return;

  if (!allCollaborators.length) {
    if (controls) controls.style.display = 'none';
    grid.innerHTML = `
      <div class="collab-state">
        <span class="mono" style="color:var(--lime)">AWAITING FIRST PUBLISHED STORY</span>
        <h3 style="font-size:2.2rem;margin:10px 0">No published collaborators yet.</h3>
        <p style="max-width:48ch;margin:0 auto">Worked alongside Niladri on a build or hackathon? Share your experience to be featured here once verified and reviewed.</p>
        <button class="btn f" id="collab-empty-share" type="button" style="margin-top:18px">Share your experience</button>
      </div>
    `;
    document.getElementById('collab-empty-share')?.addEventListener('click', () => openSubmissionModalFn?.());
    return;
  }

  if (controls) controls.style.display = '';

  const list = filterCollaborators(allCollaborators, filters);
  if (!list.length) {
    grid.innerHTML = `
      <div class="collab-state">
        <p class="mono">No collaborators match the current filters.</p>
        <button class="btn" id="collab-reset-empty" type="button" style="margin-top:14px">Clear filters</button>
      </div>
    `;
    document.getElementById('collab-reset-empty')?.addEventListener('click', clearFilters);
    return;
  }

  grid.innerHTML = list.map((c, idx) => {
    const isFeatured = idx === 0;
    const excerpt = c.testimonials?.[0]?.review_text || '';
    const projectNames = (c.projects || []).map(p => p.name).join(', ');
    const profileHref = `/collaborator.html?slug=${encodeURIComponent(c.slug)}`;

    return `
      <article class="collab-card ${isFeatured ? 'featured' : ''}">
        <div class="cc-media">
          ${c.avatar_url
            ? `<img src="${esc(c.avatar_url)}" alt="${esc(c.full_name)}" loading="lazy">`
            : `<div class="spot-fallback" aria-hidden="true">${esc(initials(c.full_name))}</div>`}
          <div class="cc-overlay"></div>
          ${isFeatured ? '<span class="cc-badge">FEATURED</span>' : ''}
        </div>
        <div class="cc-body">
          <span class="cc-role">${esc(c.professional_role)}</span>
          <h3>${esc(c.full_name)}</h3>
          ${projectNames ? `<div class="tags"><span>${esc(projectNames)}</span></div>` : ''}
          ${c.bio ? `<p class="cc-bio">${esc(c.bio)}</p>` : ''}
          ${excerpt ? `<blockquote class="cc-quote">“${esc(excerpt)}”</blockquote>` : ''}
          <div class="cc-foot">
            <div class="cc-links">
              ${c.portfolio_url ? `<a href="${esc(c.portfolio_url)}" target="_blank" rel="noopener">Portfolio ↗</a>` : ''}
              ${c.github_url ? `<a href="${esc(c.github_url)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
              ${c.linkedin_url ? `<a href="${esc(c.linkedin_url)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ''}
            </div>
            <a class="cc-profile-link" href="${profileHref}">View profile →</a>
          </div>
        </div>
      </article>
    `;
  }).join('');

  attachCardTilt(grid);
}

function populateFilterOptions() {
  const roleSel = document.getElementById('collab-role-filter');
  const projSel = document.getElementById('collab-project-filter');
  const formProjSel = document.getElementById('cs-project');

  if (roleSel) {
    const roles = [...new Set(allCollaborators.map(c => c.professional_role).filter(Boolean))];
    roleSel.innerHTML = '<option value="">All roles</option>' +
      roles.map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('');
  }
  if (projSel) {
    projSel.innerHTML = '<option value="">All projects</option>' +
      allProjects.map(p => `<option value="${esc(p.slug)}">${esc(p.name)}</option>`).join('');
  }
  if (formProjSel) {
    formProjSel.innerHTML = '<option value="">Select a project</option>' +
      allProjects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  }
}

function clearFilters() {
  filters = { search: '', role: '', project: '' };
  const s = document.getElementById('collab-search');
  const r = document.getElementById('collab-role-filter');
  const p = document.getElementById('collab-project-filter');
  if (s) s.value = '';
  if (r) r.value = '';
  if (p) p.value = '';
  renderGallery();
}

function wireSubmissionModal() {
  const modal = document.getElementById('collab-modal');
  const openBtn = document.getElementById('share-exp-btn');
  const closeBtn = document.getElementById('cm-close');
  const bodyBox = document.getElementById('cm-form-wrap');

  if (!modal || !openBtn || !bodyBox) return;

  const initialFormMarkup = bodyBox.innerHTML;
  let avatarBase64 = null;

  function bindFormEvents() {
    const form = document.getElementById('collab-form');
    const avatarInput = document.getElementById('cs-avatar');
    const reviewInput = document.getElementById('cs-review');
    const charCount = document.getElementById('cs-count');
    const errBox = document.getElementById('cs-error');
    const formProjSel = document.getElementById('cs-project');
    if (!form) return;

    avatarBase64 = null;
    if (formProjSel) {
      formProjSel.innerHTML = '<option value="">Select a project</option>' +
        allProjects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    }

    reviewInput?.addEventListener('input', () => {
      if (charCount) {
        charCount.textContent = `${reviewInput.value.trim().length} / ${COLLABORATOR_CONFIG.testimonialMaxLength}`;
      }
    });

    avatarInput?.addEventListener('change', () => {
      errBox.textContent = '';
      avatarBase64 = null;
      const file = avatarInput.files?.[0];
      if (!file) return;
      const check = validateAvatarFile(file);
      if (!check.valid) {
        errBox.textContent = check.error;
        avatarInput.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => { avatarBase64 = reader.result; };
      reader.readAsDataURL(file);
    });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      errBox.textContent = '';

      const payload = {
        full_name: document.getElementById('cs-name')?.value,
        email: document.getElementById('cs-email')?.value,
        professional_role: document.getElementById('cs-role')?.value,
        project_id: document.getElementById('cs-project')?.value,
        review_text: document.getElementById('cs-review')?.value,
        portfolio_url: document.getElementById('cs-portfolio')?.value,
        github_url: document.getElementById('cs-github')?.value,
        linkedin_url: document.getElementById('cs-linkedin')?.value,
        consent_to_publish: document.getElementById('cs-consent-pub')?.checked,
        consent_to_links: document.getElementById('cs-consent-links')?.checked,
        website_hp: document.getElementById('cs-hp')?.value,
        avatar_base64: avatarBase64,
      };

      const check = validateSubmission(payload);
      if (!check.valid) {
        errBox.textContent = Object.values(check.errors)[0];
        return;
      }

      const submitBtn = document.getElementById('cs-submit');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting...';
      }

      try {
        const res = await submitTestimonial(payload);
        const deliveryNote =
          res.email_delivery === 'sent'
            ? 'Please check your inbox and confirm your email address within 24 hours so your testimonial can be reviewed.'
            : 'Your submission is recorded as PENDING review.';

        bodyBox.innerHTML = `
          <div class="cm-success" role="status">
            <span class="mono" style="color:var(--lime)">STATUS: ${esc(res.status || 'PENDING')}</span>
            <h3>Submission received.</h3>
            <p>${esc(res.message || 'Thank you for sharing your experience. Your submission has been received and is awaiting review.')}</p>
            <p class="mono" style="color:var(--mut)">${esc(deliveryNote)}</p>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <button class="btn f" type="button" id="cm-done">Close</button>
              <button class="btn" type="button" id="cm-another">Submit another</button>
            </div>
          </div>
        `;
        document.getElementById('cm-done')?.addEventListener('click', closeModal);
        document.getElementById('cm-another')?.addEventListener('click', () => {
          bodyBox.innerHTML = initialFormMarkup;
          bindFormEvents();
        });
      } catch (err) {
        errBox.textContent = err.message || 'Could not submit testimonial.';
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit experience';
        }
      }
    });
  }

  const openModal = () => {
    if (!document.getElementById('collab-form')) {
      bodyBox.innerHTML = initialFormMarkup;
      bindFormEvents();
    }
    modal.classList.add('open');
    document.getElementById('cs-name')?.focus();
  };
  const closeModal = () => modal.classList.remove('open');

  openSubmissionModalFn = openModal;
  openBtn.addEventListener('click', openModal);
  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && modal.classList.contains('open')) closeModal(); });

  bindFormEvents();
}

async function loadPublicData() {
  const grid = document.getElementById('collab-grid');
  if (!grid) return;

  grid.innerHTML = '<div class="collab-state mono" role="status">Loading collaborators...</div>';

  const [collabRes, spotRes, projectsRes] = await Promise.allSettled([
    fetchPublishedCollaborators(),
    fetchActiveSpotlight(),
    fetchPublishedProjects(),
  ]);

  if (projectsRes.status === 'fulfilled') {
    allProjects = projectsRes.value || [];
  }

  if (collabRes.status === 'rejected') {
    grid.innerHTML = `
      <div class="collab-state" role="alert">
        <p class="mono">Could not load collaborators: ${esc(collabRes.reason?.message || 'Network error')}</p>
        <button class="btn" id="collab-retry" type="button" style="margin-top:14px">Retry</button>
      </div>
    `;
    document.getElementById('collab-retry')?.addEventListener('click', loadPublicData);
    populateFilterOptions();
    return;
  }

  allCollaborators = collabRes.value?.data || [];
  populateFilterOptions();
  renderSpotlight(spotRes.status === 'fulfilled' ? spotRes.value?.data : null);
  renderGallery();
  initCollaboratorAnimations();
}

async function init() {
  if (!document.getElementById('collab-grid')) return;

  wireSubmissionModal();
  await loadPublicData();

  document.getElementById('collab-search')?.addEventListener('input', e => {
    filters.search = e.target.value;
    renderGallery();
  });
  document.getElementById('collab-role-filter')?.addEventListener('change', e => {
    filters.role = e.target.value;
    renderGallery();
  });
  document.getElementById('collab-project-filter')?.addEventListener('change', e => {
    filters.project = e.target.value;
    renderGallery();
  });
  document.getElementById('collab-clear-filters')?.addEventListener('click', clearFilters);
}

init();
