import {
  fetchAdminDashboardData,
  getAdminSession,
  manuallyVerifySubmissionEmail,
  moderateSubmission,
  requestPasswordReset,
  saveSpotlight,
  signInAdmin,
  signOutAdmin,
  updateCollaboratorStatus,
  updateTestimonialStatus,
  validateResetEmail,
} from './services/moderationService.js';

const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// Theme toggle
const root = document.documentElement;
function setTheme(t, save) {
  root.dataset.theme = t;
  if (save) { try { localStorage.setItem('nd-theme', t); } catch {} }
  const b = document.getElementById('theme');
  if (b) b.textContent = t === 'dark' ? '☀' : '☾';
}
setTheme(root.dataset.theme === 'light' ? 'light' : 'dark', false);
document.getElementById('theme')?.addEventListener('click', () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
});

let currentTab = 'submissions';
let dashData = null;
let statusBanner = { type: '', text: '' };

function setNotice(type, text) {
  statusBanner = { type, text };
  const el = document.getElementById('adm-notice');
  if (!el) return;
  if (!text) {
    el.style.display = 'none';
    el.textContent = '';
    return;
  }
  el.style.display = 'block';
  el.style.borderColor = type === 'error' ? '#ff7b7b' : 'var(--lime)';
  el.style.color = type === 'error' ? '#ff7b7b' : 'var(--lime)';
  el.textContent = text;
  if (type === 'error' && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function renderLogin(message = '') {
  const host = document.getElementById('adm-root');
  const logoutBtn = document.getElementById('adm-logout');
  if (logoutBtn) logoutBtn.style.display = 'none';

  host.innerHTML = `
    <div class="adm-login">
      <span class="mono" style="color:var(--lime)">PROTECTED ROUTE</span>
      <h1 style="font-size:2.6rem;margin:8px 0 14px">Admin Sign In</h1>
      <p style="color:var(--mut);margin-bottom:18px">Authentication and server-side role verification via Supabase Auth are required.</p>
      <form id="adm-login-form" style="max-width:none;margin:0">
        <div class="collab-field">
          <label for="adm-email">Email</label>
          <input id="adm-email" type="email" autocomplete="username" required>
        </div>
        <div class="collab-field">
          <label for="adm-pass">Password</label>
          <input id="adm-pass" type="password" autocomplete="current-password" required>
        </div>
        <div class="adm-aux-row">
          <button class="adm-text-link" id="adm-forgot-btn" type="button">Forgot Password?</button>
        </div>
        <div class="cm-error" id="adm-login-err" role="alert">${esc(message)}</div>
        <button class="btn f" id="adm-login-btn" type="submit">Sign in</button>
      </form>
    </div>
  `;

  document.getElementById('adm-forgot-btn')?.addEventListener('click', () => {
    const emailVal = document.getElementById('adm-email')?.value.trim() || '';
    renderForgotPassword(emailVal);
  });

  document.getElementById('adm-login-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = document.getElementById('adm-login-err');
    const btn = document.getElementById('adm-login-btn');
    errEl.textContent = '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Signing in...';
    }
    try {
      await signInAdmin(
        document.getElementById('adm-email').value.trim(),
        document.getElementById('adm-pass').value
      );
      statusBanner = { type: '', text: '' };
      await loadDashboard();
    } catch (err) {
      errEl.textContent = err.message || 'Sign in failed.';
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Sign in';
      }
    }
  });
}

function renderForgotPassword(prefillEmail = '') {
  const host = document.getElementById('adm-root');
  const logoutBtn = document.getElementById('adm-logout');
  if (logoutBtn) logoutBtn.style.display = 'none';

  host.innerHTML = `
    <div class="adm-login">
      <span class="mono" style="color:var(--lime)">ACCOUNT RECOVERY</span>
      <h1 style="font-size:2.4rem;margin:8px 0 12px">Reset Password</h1>
      <p style="color:var(--mut);margin-bottom:18px">Enter your administrator email address to receive a one-time password reset link.</p>
      <form id="adm-forgot-form" style="max-width:none;margin:0" novalidate>
        <div class="collab-field">
          <label for="adm-reset-email">Email</label>
          <input id="adm-reset-email" type="email" autocomplete="email" value="${esc(prefillEmail)}" required>
        </div>
        <div class="cm-error" id="adm-forgot-err" role="alert"></div>
        <div class="adm-status-ok" id="adm-forgot-ok" role="status" style="display:none"></div>
        <button class="btn f" id="adm-forgot-submit" type="submit">Send reset link</button>
      </form>
      <div class="adm-back-row">
        <button class="adm-text-link" id="adm-back-login" type="button">← Back to sign in</button>
      </div>
    </div>
  `;

  document.getElementById('adm-back-login')?.addEventListener('click', () => {
    renderLogin();
  });

  document.getElementById('adm-forgot-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const emailInput = document.getElementById('adm-reset-email');
    const errEl = document.getElementById('adm-forgot-err');
    const okEl = document.getElementById('adm-forgot-ok');
    const btn = document.getElementById('adm-forgot-submit');

    errEl.textContent = '';
    okEl.style.display = 'none';
    okEl.textContent = '';

    const check = validateResetEmail(emailInput?.value || '');
    if (!check.valid) {
      errEl.textContent = check.error;
      emailInput?.focus();
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending...';
    }

    try {
      const res = await requestPasswordReset(check.email);
      okEl.textContent = res.message;
      okEl.style.display = 'block';
    } catch (err) {
      errEl.textContent = err.message || 'Unable to process password reset right now. Please try again.';
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Send reset link';
      }
    }
  });
}

function renderTabBody() {
  const box = document.getElementById('adm-tab-body');
  if (!box || !dashData) return;

  if (currentTab === 'submissions') {
    if (!dashData.submissions.length) {
      box.innerHTML = '<div class="collab-state mono">No submissions in moderation queue.</div>';
      return;
    }
    box.innerHTML = `<div class="adm-list">${dashData.submissions.map(s => `
      <article class="adm-item">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <span class="mono" style="color:var(--lime)">${esc(s.status)} · ${s.email_verified ? 'EMAIL VERIFIED' : 'UNVERIFIED EMAIL'}${s.projects?.name ? ' · ' + esc(s.projects.name) : ''}</span>
            <h3 style="font-size:1.9rem">${esc(s.full_name)}</h3>
            <span class="mono">${esc(s.professional_role)} · ${esc(s.email)}</span>
          </div>
          <span class="mono">${esc(new Date(s.created_at).toLocaleString())}</span>
        </div>
        <p style="color:var(--tx)">“${esc(s.review_text)}”</p>
        <div class="cc-links">
          ${s.portfolio_url ? `<a href="${esc(s.portfolio_url)}" target="_blank" rel="noopener">Portfolio ↗</a>` : ''}
          ${s.github_url ? `<a href="${esc(s.github_url)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
          ${s.linkedin_url ? `<a href="${esc(s.linkedin_url)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ''}
        </div>
        ${s.status !== 'APPROVED' ? `
          <div class="adm-actions">
            <button class="btn f" data-mod="APPROVE" data-id="${esc(s.id)}" ${!s.email_verified || s.status === 'ARCHIVED' ? 'disabled title="Requires verified email and non-archived status"' : ''}>Approve & Publish</button>
            ${s.status === 'PENDING' && !s.email_verified ? `<button class="btn" data-mod="MANUAL_VERIFY_EMAIL" data-id="${esc(s.id)}">Manually Verify Email</button>` : ''}
            <button class="btn" data-mod="NEEDS_CHANGES" data-id="${esc(s.id)}">Request Changes</button>
            <button class="btn" data-mod="REJECT" data-id="${esc(s.id)}">Reject</button>
            <button class="btn" data-mod="ARCHIVE" data-id="${esc(s.id)}">Archive</button>
          </div>
          ${s.status === 'PENDING' && !s.email_verified ? '<div class="adm-verify-hint">Email is unverified — Approve &amp; Publish unlocks after collaborator email verification or manual admin verification.</div>' : ''}
        ` : ''}
      </article>
    `).join('')}</div>`;

    box.querySelectorAll('[data-mod]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.mod;
        const submissionId = btn.dataset.id;
        let reason = '';
        if (action === 'MANUAL_VERIFY_EMAIL') {
          const confirmed = confirm(
            "Manually confirm this collaborator's email identity?\n\nThis marks the submission email as verified and logs the manual verification in the audit trail. It does not automatically approve or publish the submission."
          );
          if (!confirmed) return;
        }
        if (action === 'REJECT' || action === 'NEEDS_CHANGES') {
          reason = prompt(`Enter reason for ${action}:`) || '';
          if (!reason.trim()) return;
        }
        if ((action === 'REJECT' || action === 'ARCHIVE') && !confirm(`Confirm ${action} on this submission?`)) {
          return;
        }
        const origLabel = btn.textContent;
        btn.disabled = true;
        btn.textContent =
          action === 'MANUAL_VERIFY_EMAIL' ? 'Verifying...' :
          action === 'APPROVE' ? 'Approving...' : 'Working...';
        setNotice('', '');
        try {
          if (action === 'MANUAL_VERIFY_EMAIL') {
            await manuallyVerifySubmissionEmail(submissionId);
            statusBanner = {
              type: 'ok',
              text: 'Email manually verified. Review and click Approve & Publish when ready.',
            };
          } else {
            await moderateSubmission({ submissionId, action, reason });
            statusBanner = { type: 'ok', text: `Submission updated: ${action}.` };
          }
          await loadDashboard();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = origLabel;
          setNotice('error', err.message || 'Moderation action failed.');
        }
      });
    });
  } else if (currentTab === 'collaborators') {
    if (!dashData.collaborators.length) {
      box.innerHTML = '<div class="collab-state mono">No collaborators published yet.</div>';
      return;
    }
    box.innerHTML = `<div class="adm-list">${dashData.collaborators.map(c => `
      <article class="adm-item">
        <span class="mono" style="color:var(--lime)">${c.is_archived ? 'ARCHIVED' : (c.is_published ? 'PUBLISHED' : 'UNPUBLISHED')}</span>
        <h3 style="font-size:1.9rem">${esc(c.full_name)}</h3>
        <span class="mono">${esc(c.professional_role)} · /collaborators/${esc(c.slug)}</span>
        <div class="adm-actions">
          <button class="btn" data-col-pub="${esc(c.id)}" data-val="${!c.is_published}">${c.is_published ? 'Unpublish' : 'Publish'}</button>
          <button class="btn" data-col-arch="${esc(c.id)}" data-val="${!c.is_archived}">${c.is_archived ? 'Restore' : 'Archive'}</button>
        </div>
      </article>
    `).join('')}</div>`;

    box.querySelectorAll('[data-col-pub]').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await updateCollaboratorStatus(btn.dataset.colPub, { is_published: btn.dataset.val === 'true' });
          statusBanner = { type: 'ok', text: 'Collaborator publication status updated.' };
          await loadDashboard();
        } catch (err) {
          btn.disabled = false;
          setNotice('error', err.message);
        }
      });
    });
    box.querySelectorAll('[data-col-arch]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Confirm collaborator archive status change?')) return;
        btn.disabled = true;
        try {
          await updateCollaboratorStatus(btn.dataset.colArch, { is_archived: btn.dataset.val === 'true' });
          statusBanner = { type: 'ok', text: 'Collaborator archive status updated.' };
          await loadDashboard();
        } catch (err) {
          btn.disabled = false;
          setNotice('error', err.message);
        }
      });
    });
  } else if (currentTab === 'testimonials') {
    if (!dashData.testimonials.length) {
      box.innerHTML = '<div class="collab-state mono">No testimonials found.</div>';
      return;
    }
    box.innerHTML = `<div class="adm-list">${dashData.testimonials.map(t => `
      <article class="adm-item">
        <span class="mono" style="color:var(--lime)">${esc(t.status)} ${t.is_featured ? '· FEATURED' : ''}</span>
        <p>“${esc(t.review_text)}”</p>
        <span class="mono">${esc(t.collaborators?.full_name || '')}</span>
        <div class="adm-actions">
          <button class="btn" data-t-feat="${esc(t.id)}" data-val="${!t.is_featured}">${t.is_featured ? 'Unfeature' : 'Feature'}</button>
          <button class="btn" data-t-arch="${esc(t.id)}">Archive</button>
        </div>
      </article>
    `).join('')}</div>`;

    box.querySelectorAll('[data-t-feat]').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await updateTestimonialStatus(btn.dataset.tFeat, { is_featured: btn.dataset.val === 'true' });
          statusBanner = { type: 'ok', text: 'Testimonial featured flag updated.' };
          await loadDashboard();
        } catch (err) {
          btn.disabled = false;
          setNotice('error', err.message);
        }
      });
    });
    box.querySelectorAll('[data-t-arch]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Archive this testimonial?')) return;
        btn.disabled = true;
        try {
          await updateTestimonialStatus(btn.dataset.tArch, { status: 'ARCHIVED' });
          statusBanner = { type: 'ok', text: 'Testimonial archived.' };
          await loadDashboard();
        } catch (err) {
          btn.disabled = false;
          setNotice('error', err.message);
        }
      });
    });
  } else if (currentTab === 'spotlight') {
    const pubCollabs = dashData.collaborators.filter(c => c.is_published && !c.is_archived);
    if (!pubCollabs.length) {
      box.innerHTML = '<div class="collab-state mono">Approve and publish at least one collaborator before scheduling a spotlight.</div>';
      return;
    }
    box.innerHTML = `
      <form id="adm-spot-form" class="adm-item" style="max-width:640px;margin:0">
        <span class="mono" style="color:var(--lime)">SCHEDULE EDITORIAL SPOTLIGHT</span>
        <div class="collab-field">
          <label for="sp-col">Collaborator</label>
          <select id="sp-col" required>
            ${pubCollabs.map(c => `<option value="${esc(c.id)}">${esc(c.full_name)}</option>`).join('')}
          </select>
        </div>
        <div class="collab-field">
          <label for="sp-title">Title</label>
          <input id="sp-title" required placeholder="Featured Collaborator Spotlight">
        </div>
        <div class="collab-field">
          <label for="sp-desc">Description</label>
          <textarea id="sp-desc" rows="3"></textarea>
        </div>
        <div class="cm-grid">
          <div class="collab-field"><label for="sp-start">Starts At</label><input id="sp-start" type="datetime-local"></div>
          <div class="collab-field"><label for="sp-end">Ends At</label><input id="sp-end" type="datetime-local"></div>
        </div>
        <label class="cm-check"><input id="sp-active" type="checkbox" checked><span>Activate immediately (deactivates previous spotlight)</span></label>
        <button class="btn f" id="sp-submit" type="submit" style="align-self:flex-start">Save Spotlight</button>
      </form>
    `;
    document.getElementById('adm-spot-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = document.getElementById('sp-submit');
      if (btn) btn.disabled = true;
      try {
        await saveSpotlight({
          collaborator_id: document.getElementById('sp-col').value,
          title: document.getElementById('sp-title').value.trim(),
          description: document.getElementById('sp-desc').value.trim(),
          starts_at: document.getElementById('sp-start').value || null,
          ends_at: document.getElementById('sp-end').value || null,
          is_active: document.getElementById('sp-active').checked,
        });
        statusBanner = { type: 'ok', text: 'Editorial spotlight saved.' };
        await loadDashboard();
      } catch (err) {
        if (btn) btn.disabled = false;
        setNotice('error', err.message);
      }
    });
  } else if (currentTab === 'logs') {
    box.innerHTML = dashData.logs.length
      ? `<div class="adm-list">${dashData.logs.map(l => `
          <div class="adm-item">
            <span class="mono" style="color:var(--lime)">${esc(l.action)} · ${esc(new Date(l.created_at).toLocaleString())}</span>
            ${l.reason ? `<p>${esc(l.reason)}</p>` : ''}
          </div>
        `).join('')}</div>`
      : '<div class="collab-state mono">No moderation audit logs yet.</div>';
  }
}

function renderDashboard() {
  const host = document.getElementById('adm-root');
  host.innerHTML = `
    <span class="mono" style="color:var(--lime)">PEOPLE BEHIND THE BUILDS — MODERATION (${esc(dashData.admin?.role?.toUpperCase() || 'ADMIN')})</span>
    <h1 style="font-size:clamp(2.4rem,4vw,3.6rem);margin:8px 0">Collaborator Dashboard</h1>
    <div id="adm-notice" class="dev-banner" role="status" style="display:${statusBanner.text ? 'block' : 'none'};border-color:${statusBanner.type === 'error' ? '#ff7b7b' : 'var(--lime)'};color:${statusBanner.type === 'error' ? '#ff7b7b' : 'var(--lime)'}">${esc(statusBanner.text)}</div>
    <div class="adm-stats">
      <div class="adm-stat"><span class="mono">Pending Submissions</span><strong>${dashData.stats.pending}</strong></div>
      <div class="adm-stat"><span class="mono">Published Testimonials</span><strong>${dashData.stats.publishedTestimonials}</strong></div>
      <div class="adm-stat"><span class="mono">Total Collaborators</span><strong>${dashData.stats.totalCollaborators}</strong></div>
      <div class="adm-stat"><span class="mono">Active Spotlights</span><strong>${dashData.stats.activeSpotlights}</strong></div>
    </div>
    <div class="adm-tabs" role="tablist">
      <button class="${currentTab === 'submissions' ? 'on' : ''}" data-tab="submissions">Submissions</button>
      <button class="${currentTab === 'collaborators' ? 'on' : ''}" data-tab="collaborators">Collaborators</button>
      <button class="${currentTab === 'testimonials' ? 'on' : ''}" data-tab="testimonials">Testimonials</button>
      <button class="${currentTab === 'spotlight' ? 'on' : ''}" data-tab="spotlight">Spotlight</button>
      <button class="${currentTab === 'logs' ? 'on' : ''}" data-tab="logs">Audit Logs</button>
    </div>
    <div id="adm-tab-body"></div>
  `;

  host.querySelectorAll('[data-tab]').forEach(b => {
    b.addEventListener('click', () => {
      currentTab = b.dataset.tab;
      statusBanner = { type: '', text: '' };
      renderDashboard();
    });
  });
  renderTabBody();
}

async function loadDashboard() {
  const host = document.getElementById('adm-root');
  if (!dashData && host) {
    host.innerHTML = '<div class="collab-state mono" role="status">Checking administrator session...</div>';
  }

  try {
    const session = await getAdminSession();
    if (!session) {
      dashData = null;
      renderLogin();
      return;
    }

    const logoutBtn = document.getElementById('adm-logout');
    if (logoutBtn) {
      logoutBtn.style.display = 'inline-block';
      logoutBtn.onclick = async () => {
        await signOutAdmin();
        dashData = null;
        renderLogin();
      };
    }

    dashData = await fetchAdminDashboardData();
    renderDashboard();
  } catch (err) {
    if (host) {
      host.innerHTML = `
        <div class="collab-state" role="alert">
          <p class="mono">Failed to load admin dashboard: ${esc(err.message)}</p>
          <button class="btn f" id="adm-retry" type="button" style="margin-top:14px">Retry</button>
        </div>
      `;
      document.getElementById('adm-retry')?.addEventListener('click', loadDashboard);
    }
  }
}

loadDashboard();
