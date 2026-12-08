import { COLLABORATOR_CONFIG } from './data/collaboratorConfig.js';
import { getSupabaseClient, isSupabaseConfigured } from './services/supabaseClient.js';
import {
  evaluatePasswordStrength,
  updateRecoveredPassword,
  validateNewPassword,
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

function getAdminLoginHref() {
  if (typeof location !== 'undefined' && location.origin !== COLLABORATOR_CONFIG.productionOrigin) {
    return '/admin.html';
  }
  return '/admin/collaborators';
}

const adminHref = getAdminLoginHref();
const headerAdminLink = document.getElementById('rp-admin-link');
if (headerAdminLink) headerAdminLink.setAttribute('href', adminHref);

function scrubUrl() {
  if (typeof history !== 'undefined' && typeof location !== 'undefined' && (location.hash || location.search)) {
    history.replaceState(null, '', location.pathname);
  }
}

function renderInvalidState(detail = '') {
  const host = document.getElementById('rp-root');
  if (!host) return;
  host.innerHTML = `
    <span class="mono" style="color:#ff7b7b">RECOVERY LINK EXPIRED OR INVALID</span>
    <h1>Unable to reset password</h1>
    <div class="rp-notice err" role="alert">
      ${esc(detail || 'This password reset link is missing, invalid, or has already expired. Please request a fresh link from the Admin Sign In page.')}
    </div>
    <div class="rp-actions">
      <a class="btn f" href="${esc(adminHref)}">Back to Admin Sign In</a>
      <a class="btn" href="/">Return to Portfolio</a>
    </div>
  `;
}

function renderSuccessState() {
  const host = document.getElementById('rp-root');
  if (!host) return;
  host.innerHTML = `
    <span class="mono" style="color:var(--lime)">PASSWORD UPDATED</span>
    <h1>All set.</h1>
    <div class="rp-notice ok" role="status">
      Your password has been updated. Your temporary recovery session has been closed — sign in with your new password to access the admin dashboard.
    </div>
    <div class="rp-actions">
      <a class="btn f" href="${esc(adminHref)}">Sign in to Admin</a>
      <a class="btn" href="/">Return to Portfolio</a>
    </div>
  `;
}

function wireVisibilityToggle(btnId, inputId) {
  const btn = document.getElementById(btnId);
  const input = document.getElementById(inputId);
  if (!btn || !input) return;
  btn.addEventListener('click', () => {
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.textContent = showing ? 'Show' : 'Hide';
    btn.setAttribute('aria-pressed', String(!showing));
    btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  });
}

function renderResetForm() {
  const host = document.getElementById('rp-root');
  if (!host) return;

  host.innerHTML = `
    <span class="mono" style="color:var(--lime)">ACCOUNT RECOVERY</span>
    <h1>Set a new password</h1>
    <p class="rp-sub">Choose a strong password for your administrator account.</p>
    <form id="rp-form" style="max-width:none;margin:0" novalidate>
      <div class="collab-field">
        <label for="rp-pass">New Password</label>
        <div class="rp-pw-wrap">
          <input id="rp-pass" type="password" autocomplete="new-password" required>
          <button class="rp-toggle" id="rp-toggle-pass" type="button" aria-pressed="false" aria-label="Show password">Show</button>
        </div>
      </div>

      <div class="rp-meter" aria-live="polite">
        <div class="rp-meter-head">
          <span>PASSWORD STRENGTH</span>
          <span id="rp-strength-label">—</span>
        </div>
        <div class="rp-meter-bars" id="rp-strength-bars" data-level="weak">
          <span></span><span></span><span></span><span></span>
        </div>
        <ul class="rp-rules" id="rp-rules">
          <li data-rule="length">10+ characters</li>
          <li data-rule="upper">Uppercase letter</li>
          <li data-rule="lower">Lowercase letter</li>
          <li data-rule="numberOrSymbol">Number or symbol</li>
        </ul>
      </div>

      <div class="collab-field">
        <label for="rp-confirm">Confirm New Password</label>
        <div class="rp-pw-wrap">
          <input id="rp-confirm" type="password" autocomplete="new-password" required>
          <button class="rp-toggle" id="rp-toggle-confirm" type="button" aria-pressed="false" aria-label="Show confirm password">Show</button>
        </div>
      </div>

      <div class="cm-error" id="rp-err" role="alert"></div>
      <button class="btn f" id="rp-submit" type="submit">Update password</button>
    </form>
  `;

  wireVisibilityToggle('rp-toggle-pass', 'rp-pass');
  wireVisibilityToggle('rp-toggle-confirm', 'rp-confirm');

  const passInput = document.getElementById('rp-pass');
  const confirmInput = document.getElementById('rp-confirm');
  const strengthLabel = document.getElementById('rp-strength-label');
  const strengthBars = document.getElementById('rp-strength-bars');
  const ruleItems = host.querySelectorAll('#rp-rules li');

  function updateStrengthUi() {
    const val = passInput?.value || '';
    if (!val) {
      if (strengthLabel) strengthLabel.textContent = '—';
      if (strengthBars) {
        strengthBars.dataset.level = 'weak';
        strengthBars.querySelectorAll('span').forEach(s => s.classList.remove('on'));
      }
      ruleItems.forEach(li => li.classList.remove('met'));
      return;
    }
    const { checks, score, label } = evaluatePasswordStrength(val);
    if (strengthLabel) strengthLabel.textContent = label.toUpperCase();
    if (strengthBars) {
      strengthBars.dataset.level = label.toLowerCase();
      strengthBars.querySelectorAll('span').forEach((s, idx) => {
        s.classList.toggle('on', idx < score);
      });
    }
    ruleItems.forEach(li => {
      const key = li.dataset.rule;
      li.classList.toggle('met', Boolean(checks[key]));
    });
  }

  passInput?.addEventListener('input', updateStrengthUi);

  document.getElementById('rp-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = document.getElementById('rp-err');
    const btn = document.getElementById('rp-submit');
    errEl.textContent = '';

    const pw = passInput?.value || '';
    const confirm = confirmInput?.value || '';
    const check = validateNewPassword(pw, confirm);
    if (!check.valid) {
      errEl.textContent = check.error;
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Updating password...';
    }

    try {
      await updateRecoveredPassword(pw, confirm);
      renderSuccessState();
    } catch (err) {
      errEl.textContent = err.message || 'Could not update password. Please request a new reset link.';
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Update password';
      }
    }
  });
}

async function initResetFlow() {
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  const queryParams = new URLSearchParams(location.search);

  // Surface Supabase callback errors (e.g., expired or already-used link) cleanly.
  const errCode = hashParams.get('error') || queryParams.get('error');
  const errDesc = hashParams.get('error_description') || queryParams.get('error_description');
  if (errCode || errDesc) {
    scrubUrl();
    renderInvalidState('This password reset link is invalid or has expired. Please request a new reset link.');
    return;
  }

  const pkceCode = (queryParams.get('code') || '').trim();
  const hashType = (hashParams.get('type') || queryParams.get('type') || '').trim();
  const hasAccessToken = Boolean(hashParams.get('access_token'));
  const hasRecoveryParams = Boolean(pkceCode || hashType === 'recovery' || hasAccessToken);

  if (!hasRecoveryParams) {
    scrubUrl();
    renderInvalidState('No valid recovery token was detected. Open the password reset link directly from your email.');
    return;
  }

  if (!isSupabaseConfigured()) {
    scrubUrl();
    renderInvalidState('Authentication service is not configured.');
    return;
  }

  try {
    const supabase = await getSupabaseClient();
    let recovered = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session && !recovered) {
        recovered = true;
        scrubUrl();
        renderResetForm();
      }
    });

    if (pkceCode) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(pkceCode);
      scrubUrl();
      if (!error && data?.session && !recovered) {
        recovered = true;
        subscription?.unsubscribe();
        renderResetForm();
        return;
      }
      if (error) {
        subscription?.unsubscribe();
        renderInvalidState('This password reset link is invalid or has expired. Please request a new reset link.');
        return;
      }
    } else {
      // Allow Supabase client to finish parsing implicit #access_token=...&type=recovery hash.
      await new Promise(resolve => setTimeout(resolve, 350));
      const { data: { session } } = await supabase.auth.getSession();
      scrubUrl();
      if (session && !recovered) {
        recovered = true;
        subscription?.unsubscribe();
        renderResetForm();
        return;
      }
    }

    // Wait briefly in case PASSWORD_RECOVERY event arrives slightly after initial check.
    setTimeout(() => {
      subscription?.unsubscribe();
      if (!recovered) {
        renderInvalidState('Your password reset session could not be verified or has expired. Please request a new reset link.');
      }
    }, 1500);
  } catch {
    scrubUrl();
    renderInvalidState('Unable to verify your reset link right now. Please request a new reset link.');
  }
}

initResetFlow();
