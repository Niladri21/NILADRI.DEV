// Testimonial submission & email verification via deployed Supabase Edge Functions
import { COLLABORATOR_CONFIG } from '../data/collaboratorConfig.js';
import { isSupabaseConfigured } from './supabaseClient.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidHttpUrl(val) {
  if (!val || !String(val).trim()) return true;
  try {
    const u = new URL(String(val).trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateSubmission(payload) {
  const errors = {};
  const full_name = String(payload.full_name || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const professional_role = String(payload.professional_role || '').trim();
  const project_id = String(payload.project_id || '').trim();
  const review_text = String(payload.review_text || '').trim();
  const portfolio_url = String(payload.portfolio_url || '').trim();
  const github_url = String(payload.github_url || '').trim();
  const linkedin_url = String(payload.linkedin_url || '').trim();

  if (payload.website_hp && String(payload.website_hp).trim() !== '') {
    errors.form = 'Spam protection triggered.';
  }
  if (full_name.length < 2 || full_name.length > 120) {
    errors.full_name = 'Full name must be between 2 and 120 characters.';
  }
  if (!EMAIL_RE.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }
  if (professional_role.length < 2 || professional_role.length > 120) {
    errors.professional_role = 'Please enter your professional role.';
  }
  if (!UUID_RE.test(project_id)) {
    errors.project_id = 'Please select a valid collaboration project.';
  }
  if (
    review_text.length < COLLABORATOR_CONFIG.testimonialMinLength ||
    review_text.length > COLLABORATOR_CONFIG.testimonialMaxLength
  ) {
    errors.review_text = `Testimonial must be between ${COLLABORATOR_CONFIG.testimonialMinLength} and ${COLLABORATOR_CONFIG.testimonialMaxLength} characters.`;
  }
  if (!payload.consent_to_publish) {
    errors.consent_to_publish = 'Consent to publish is required.';
  }
  if (!isValidHttpUrl(portfolio_url)) errors.portfolio_url = 'Invalid Portfolio URL (use http:// or https://).';
  if (!isValidHttpUrl(github_url)) errors.github_url = 'Invalid GitHub URL (use http:// or https://).';
  if (!isValidHttpUrl(linkedin_url)) errors.linkedin_url = 'Invalid LinkedIn URL (use http:// or https://).';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    cleaned: {
      full_name,
      email,
      professional_role,
      project_id,
      review_text,
      portfolio_url,
      github_url,
      linkedin_url,
      consent_to_publish: Boolean(payload.consent_to_publish),
      consent_to_links: Boolean(payload.consent_to_links),
      website_hp: String(payload.website_hp || ''),
      avatar_base64: payload.avatar_base64 || null,
    },
  };
}

export function validateAvatarFile(file) {
  if (!file) return { valid: true };
  if (!COLLABORATOR_CONFIG.allowedAvatarTypes.includes(file.type)) {
    return { valid: false, error: 'Profile image must be JPEG, PNG, or WebP.' };
  }
  if (file.size > COLLABORATOR_CONFIG.maxAvatarBytes) {
    return { valid: false, error: 'Profile image must be 2 MB or smaller.' };
  }
  return { valid: true };
}

export async function submitTestimonial(payload, fetchImpl = globalThis.fetch) {
  const check = validateSubmission(payload);
  if (!check.valid) {
    const err = new Error(Object.values(check.errors)[0] || 'Validation failed.');
    err.fields = check.errors;
    throw err;
  }

  if (!isSupabaseConfigured()) {
    throw new Error('Supabase backend is not configured.');
  }

  const endpoint = `${COLLABORATOR_CONFIG.supabaseFunctionsUrl}/submit-testimonial`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    referrerPolicy: 'no-referrer',
    headers: {
      'Content-Type': 'application/json',
      apikey: COLLABORATOR_CONFIG.supabasePublishableKey,
    },
    body: JSON.stringify(check.cleaned),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 403 && body.error === 'Origin not allowed') {
      throw new Error('Submission blocked by server origin policy (ALLOWED_ORIGIN). Ensure this site origin is allowlisted in Supabase.');
    }
    throw new Error(body.error || 'Could not submit testimonial. Please try again.');
  }
  return body;
}

export async function verifySubmissionEmail(token, fetchImpl = globalThis.fetch) {
  const cleanToken = String(token || '').trim();
  if (!UUID_RE.test(cleanToken)) {
    throw new Error('Invalid verification token format.');
  }
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase backend is not configured.');
  }

  const endpoint = `${COLLABORATOR_CONFIG.supabaseFunctionsUrl}/verify-email`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    referrerPolicy: 'no-referrer',
    headers: {
      'Content-Type': 'application/json',
      apikey: COLLABORATOR_CONFIG.supabasePublishableKey,
    },
    body: JSON.stringify({ token: cleanToken }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 403 && body.error === 'Origin not allowed') {
      throw new Error('Verification blocked by server origin policy (ALLOWED_ORIGIN).');
    }
    throw new Error(body.error || 'Invalid or expired verification token.');
  }
  return body;
}
