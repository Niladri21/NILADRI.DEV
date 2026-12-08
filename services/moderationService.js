// Admin authentication, moderation queue, collaborator/testimonial/spotlight management & audit logs
// Strictly enforced via Supabase Auth + server-side PostgreSQL RLS (public.is_admin()) + admin-moderate Edge Function.
import { COLLABORATOR_CONFIG } from '../data/collaboratorConfig.js';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RESET_COOLDOWN_MS = 60_000;
let lastResetRequestAt = 0;

export function resetPasswordCooldownForTests() {
  lastResetRequestAt = 0;
}

export function getPasswordResetRedirectUrl(loc = typeof location !== 'undefined' ? location : null) {
  if (loc && loc.origin && loc.origin !== COLLABORATOR_CONFIG.productionOrigin) {
    return `${loc.origin}/reset-password.html`;
  }
  return `${COLLABORATOR_CONFIG.productionOrigin}/admin/reset-password`;
}

export function validateResetEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(clean)) {
    return { valid: false, error: 'Please enter a valid email address.', email: clean };
  }
  return { valid: true, error: '', email: clean };
}

export function evaluatePasswordStrength(password) {
  const pw = String(password || '');
  const checks = {
    length: pw.length >= 10,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    numberOrSymbol: /[\d\W_]/.test(pw),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const label = score <= 1 ? 'Weak' : score <= 3 ? 'Fair' : 'Strong';
  return { checks, score, label };
}

export function validateNewPassword(password, confirmPassword) {
  const pw = String(password || '');
  const confirm = String(confirmPassword || '');
  if (pw.length < 10) {
    return { valid: false, error: 'Password must be at least 10 characters long.' };
  }
  const { checks } = evaluatePasswordStrength(pw);
  if (!checks.upper || !checks.lower || !checks.numberOrSymbol) {
    return { valid: false, error: 'Include uppercase, lowercase, and at least one number or symbol.' };
  }
  if (pw !== confirm) {
    return { valid: false, error: 'Passwords do not match.' };
  }
  return { valid: true, error: '' };
}

export async function requestPasswordReset(email, { redirectTo, now = Date.now } = {}) {
  const check = validateResetEmail(email);
  if (!check.valid) throw new Error(check.error);

  const ts = now();
  const waitMs = RESET_COOLDOWN_MS - (ts - lastResetRequestAt);
  if (lastResetRequestAt > 0 && waitMs > 0) {
    const secs = Math.ceil(waitMs / 1000);
    throw new Error(`Please wait ${secs}s before requesting another reset link.`);
  }

  if (!isSupabaseConfigured()) {
    throw new Error('Supabase backend is not configured.');
  }

  const supabase = await getSupabaseClient();
  const targetUrl = redirectTo || getPasswordResetRedirectUrl();
  const { error } = await supabase.auth.resetPasswordForEmail(check.email, {
    redirectTo: targetUrl,
  });

  if (error) {
    if (error.status === 429 || /rate limit/i.test(error.message || '')) {
      throw new Error('Too many reset requests. Please try again later.');
    }
    throw new Error('Unable to process password reset right now. Please try again.');
  }

  lastResetRequestAt = ts;
  return {
    ok: true,
    message: 'If an eligible account exists for this email, a password reset link has been sent. Please check your inbox.',
  };
}

export async function updateRecoveredPassword(newPassword, confirmPassword) {
  const check = validateNewPassword(newPassword, confirmPassword);
  if (!check.valid) throw new Error(check.error);

  if (!isSupabaseConfigured()) {
    throw new Error('Supabase backend is not configured.');
  }

  const supabase = await getSupabaseClient();
  const { data: { session }, error: sessErr } = await supabase.auth.getSession();
  if (sessErr || !session) {
    throw new Error('Your password reset session is missing or expired. Please request a new reset link.');
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    throw new Error(error.message || 'Could not update password. Please request a new reset link.');
  }

  // Sign out the temporary recovery session so the admin signs in cleanly with their new password.
  await supabase.auth.signOut().catch(() => null);
  return { ok: true };
}

export async function getAdminSession() {
  if (!isSupabaseConfigured()) return null;
  const supabase = await getSupabaseClient();

  const { data: { session }, error: sessErr } = await supabase.auth.getSession();
  if (sessErr || !session?.access_token) return null;

  // Server-side verification of JWT with Supabase Auth
  const { data: { user }, error: userErr } = await supabase.auth.getUser();
  if (userErr || !user) return null;

  // Server-side authorization check via RLS-protected public.admin_users
  const { data: adminRow, error: roleErr } = await supabase
    .from('admin_users')
    .select('role')
    .eq('user_id', user.id)
    .maybeSingle();

  if (roleErr || !adminRow) return null;
  return { user, role: adminRow.role, accessToken: session.access_token };
}

export async function signInAdmin(email, password) {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase backend is not configured.');
  }
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);

  // Verify admin_users authorization immediately; sign out non-admins
  const { data: adminRow, error: roleErr } = await supabase
    .from('admin_users')
    .select('role')
    .eq('user_id', data.user.id)
    .maybeSingle();

  if (roleErr || !adminRow) {
    await supabase.auth.signOut();
    throw new Error('Forbidden: your account does not have administrator privileges.');
  }
  return { user: data.user, role: adminRow.role };
}

export async function signOutAdmin() {
  if (!isSupabaseConfigured()) return;
  const supabase = await getSupabaseClient();
  await supabase.auth.signOut();
}

export async function fetchAdminDashboardData() {
  const session = await getAdminSession();
  if (!session) {
    throw new Error('Unauthorized: administrator authentication is required.');
  }

  const supabase = await getSupabaseClient();
  const [subsRes, colRes, testRes, spotRes, logsRes] = await Promise.all([
    supabase.from('collaborator_submissions').select('*, projects(name)').order('created_at', { ascending: false }),
    supabase.from('collaborators').select('*').order('created_at', { ascending: false }),
    supabase.from('testimonials').select('*, collaborators(full_name), projects(name)').order('created_at', { ascending: false }),
    supabase.from('spotlights').select('*, collaborators(full_name)').order('created_at', { ascending: false }),
    supabase.from('moderation_logs').select('*').order('created_at', { ascending: false }).limit(50),
  ]);

  const firstErr = subsRes.error || colRes.error || testRes.error || spotRes.error || logsRes.error;
  if (firstErr) {
    throw new Error(firstErr.message || 'Failed to load moderation records.');
  }

  const submissions = subsRes.data || [];
  const collaborators = colRes.data || [];
  const testimonials = testRes.data || [];
  const spotlights = spotRes.data || [];
  const logs = logsRes.data || [];

  return {
    admin: { email: session.user.email, role: session.role },
    submissions,
    collaborators,
    testimonials,
    spotlights,
    logs,
    stats: {
      pending: submissions.filter(s => s.status === 'PENDING').length,
      publishedTestimonials: testimonials.filter(t => t.status === 'APPROVED').length,
      totalCollaborators: collaborators.filter(c => !c.is_archived).length,
      activeSpotlights: spotlights.filter(s => s.is_active).length,
    },
  };
}

export async function moderateSubmission({ submissionId, action, reason = '' }, fetchImpl = globalThis.fetch) {
  const session = await getAdminSession();
  if (!session) {
    throw new Error('Unauthorized: please sign in as an administrator.');
  }

  const endpoint = `${COLLABORATOR_CONFIG.supabaseFunctionsUrl}/admin-moderate`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    referrerPolicy: 'no-referrer',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.accessToken}`,
      apikey: COLLABORATOR_CONFIG.supabasePublishableKey,
    },
    body: JSON.stringify({ submission_id: submissionId, action, reason }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 403 && body.error === 'Origin not allowed') {
      throw new Error('Moderation blocked by server origin policy (ALLOWED_ORIGIN).');
    }
    throw new Error(body.error || body.message || 'Moderation action failed.');
  }
  return body;
}

export async function manuallyVerifySubmissionEmail(submissionId, fetchImpl = globalThis.fetch) {
  const id = String(submissionId || '').trim();
  if (!UUID_RE.test(id)) {
    throw new Error('Invalid submission ID.');
  }
  return moderateSubmission({ submissionId: id, action: 'MANUAL_VERIFY_EMAIL' }, fetchImpl);
}

export async function updateCollaboratorStatus(id, patch) {
  const session = await getAdminSession();
  if (!session) throw new Error('Unauthorized.');
  const supabase = await getSupabaseClient();

  const { error } = await supabase.from('collaborators').update(patch).eq('id', id);
  if (error) throw new Error(error.message);

  const { error: logErr } = await supabase.from('moderation_logs').insert({
    admin_id: session.user.id,
    action: 'COLLABORATOR_UPDATE',
    reason: JSON.stringify({ collaborator_id: id, ...patch }),
  });
  if (logErr) throw new Error(logErr.message);
}

export async function updateTestimonialStatus(id, patch) {
  const session = await getAdminSession();
  if (!session) throw new Error('Unauthorized.');
  const supabase = await getSupabaseClient();

  const { error } = await supabase.from('testimonials').update(patch).eq('id', id);
  if (error) throw new Error(error.message);

  const { error: logErr } = await supabase.from('moderation_logs').insert({
    admin_id: session.user.id,
    action: 'TESTIMONIAL_UPDATE',
    reason: JSON.stringify({ testimonial_id: id, ...patch }),
  });
  if (logErr) throw new Error(logErr.message);
}

export async function saveSpotlight(payload) {
  const session = await getAdminSession();
  if (!session) throw new Error('Unauthorized.');
  const supabase = await getSupabaseClient();

  if (payload.is_active) {
    const { error: deactErr } = await supabase
      .from('spotlights')
      .update({ is_active: false })
      .eq('is_active', true);
    if (deactErr) throw new Error(deactErr.message);
  }

  const { error } = await supabase.from('spotlights').insert(payload);
  if (error) throw new Error(error.message);

  const { error: logErr } = await supabase.from('moderation_logs').insert({
    admin_id: session.user.id,
    action: 'SPOTLIGHT_SAVED',
    reason: payload.title,
  });
  if (logErr) throw new Error(logErr.message);
}
