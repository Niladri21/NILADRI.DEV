// Supabase Edge Function: submit-testimonial
// Validates input, enforces IP + email rate limiting, spam & duplicate checks,
// stages optional image upload in PRIVATE submission-avatars bucket, and inserts PENDING submission.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { resolveCorsHeaders } from '../_shared/cors.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const SEC_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidHttpUrl(val: string): boolean {
  if (!val) return true;
  try {
    const u = new URL(val);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

Deno.serve(async (req) => {
  const cors = resolveCorsHeaders(req, 'POST, OPTIONS', false);
  const HEADERS = { ...SEC_HEADERS, ...cors.headers };
  if (!cors.ok) {
    return Response.json({ error: 'Origin not allowed' }, { status: 403, headers: HEADERS });
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: HEADERS });
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: HEADERS });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const ipSalt = Deno.env.get('IP_HASH_SALT');
  if (!supabaseUrl || !serviceKey || !ipSalt) {
    return Response.json({ error: 'Server configuration error.' }, { status: 500, headers: HEADERS });
  }

  try {
    const body = await req.json();

    // Honeypot spam protection
    if (body.website_hp && String(body.website_hp).trim() !== '') {
      return Response.json({ error: 'Spam detected' }, { status: 400, headers: HEADERS });
    }

    const full_name = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const professional_role = String(body.professional_role || '').trim();
    const project_id = String(body.project_id || '').trim();
    const review_text = String(body.review_text || '').trim();
    const portfolio_url = String(body.portfolio_url || '').trim();
    const github_url = String(body.github_url || '').trim();
    const linkedin_url = String(body.linkedin_url || '').trim();
    const consent_to_publish = Boolean(body.consent_to_publish);
    const consent_to_links = Boolean(body.consent_to_links);

    if (full_name.length < 2 || full_name.length > 120) {
      return Response.json({ error: 'Full name must be between 2 and 120 characters.' }, { status: 400, headers: HEADERS });
    }
    if (!EMAIL_RE.test(email)) {
      return Response.json({ error: 'Please provide a valid email address.' }, { status: 400, headers: HEADERS });
    }
    if (professional_role.length < 2 || professional_role.length > 120) {
      return Response.json({ error: 'Professional role is required.' }, { status: 400, headers: HEADERS });
    }
    if (!UUID_RE.test(project_id)) {
      return Response.json({ error: 'Please select a valid collaboration project.' }, { status: 400, headers: HEADERS });
    }
    if (review_text.length < 20 || review_text.length > 1200) {
      return Response.json({ error: 'Testimonial must be between 20 and 1200 characters.' }, { status: 400, headers: HEADERS });
    }
    if (!consent_to_publish) {
      return Response.json({ error: 'Explicit consent to publish is required.' }, { status: 400, headers: HEADERS });
    }
    if (!isValidHttpUrl(portfolio_url) || !isValidHttpUrl(github_url) || !isValidHttpUrl(linkedin_url)) {
      return Response.json({ error: 'One or more URLs are invalid. Use http:// or https://.' }, { status: 400, headers: HEADERS });
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    const ip =
      req.headers.get('cf-connecting-ip')?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'unknown';
    const ip_hash = await sha256Hex(`${ipSalt}:${ip}`);

    // Rate limiting 1: max 3 submissions per IP per 15 minutes
    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count: recentIpCount } = await supabase
      .from('collaborator_submissions')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ip_hash)
      .gte('created_at', fifteenMinAgo);

    if ((recentIpCount ?? 0) >= 3) {
      return Response.json({ error: 'Too many submissions. Please try again later.' }, { status: 429, headers: HEADERS });
    }

    // Rate limiting 2: max 3 submissions per email per 24 hours
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: recentEmailCount } = await supabase
      .from('collaborator_submissions')
      .select('id', { count: 'exact', head: true })
      .eq('email', email)
      .gte('created_at', oneDayAgo);

    if ((recentEmailCount ?? 0) >= 3) {
      return Response.json({ error: 'Too many submissions for this email address. Please try again later.' }, { status: 429, headers: HEADERS });
    }

    // Duplicate check: same email + project within 30 days (excluding REJECTED/ARCHIVED)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: dupes } = await supabase
      .from('collaborator_submissions')
      .select('id')
      .eq('email', email)
      .eq('project_id', project_id)
      .in('status', ['PENDING', 'APPROVED', 'NEEDS_CHANGES'])
      .gte('created_at', thirtyDaysAgo)
      .limit(1);

    if (dupes && dupes.length > 0) {
      return Response.json({ error: 'A submission for this email and project was already received.' }, { status: 409, headers: HEADERS });
    }

    // Optional avatar upload -> PRIVATE staging bucket `submission-avatars` (never publicly readable)
    let avatar_path: string | null = null;
    if (body.avatar_base64 && typeof body.avatar_base64 === 'string') {
      const m = body.avatar_base64.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!m || !ALLOWED_MIME.has(m[1])) {
        return Response.json({ error: 'Avatar must be JPEG, PNG, or WebP.' }, { status: 400, headers: HEADERS });
      }
      const bin = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
      if (bin.byteLength > MAX_AVATAR_BYTES) {
        return Response.json({ error: 'Avatar exceeds 2 MB size limit.' }, { status: 400, headers: HEADERS });
      }
      const detected = detectImageMime(bin);
      if (!detected || detected !== m[1]) {
        return Response.json({ error: 'Invalid image file signature.' }, { status: 400, headers: HEADERS });
      }
      const ext = detected === 'image/png' ? 'png' : detected === 'image/webp' ? 'webp' : 'jpg';
      const safePath = `submissions/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from('submission-avatars')
        .upload(safePath, bin, { contentType: detected, upsert: false });
      if (upErr) {
        return Response.json({ error: 'Failed to store profile image.' }, { status: 500, headers: HEADERS });
      }
      avatar_path = safePath;
    }

    const verificationToken = crypto.randomUUID();
    const verification_token_hash = await sha256Hex(verificationToken);
    const verification_expires_at = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const { data: inserted, error: insErr } = await supabase
      .from('collaborator_submissions')
      .insert({
        full_name,
        email,
        professional_role,
        project_id,
        review_text,
        portfolio_url: portfolio_url || null,
        github_url: github_url || null,
        linkedin_url: linkedin_url || null,
        avatar_path,
        email_verified: false,
        verification_token_hash,
        verification_expires_at,
        consent_to_publish: true,
        consent_to_links,
        status: 'PENDING',
        ip_hash,
      })
      .select('id')
      .single();

    if (insErr || !inserted) {
      if (avatar_path) {
        await supabase.storage.from('submission-avatars').remove([avatar_path]).catch(() => null);
      }
      return Response.json({ error: 'Could not save submission.' }, { status: 500, headers: HEADERS });
    }

    // Build verification URL using `#token=` hash fragment so token never enters HTTP URL logs or Referer headers
    const resendKey = Deno.env.get('RESEND_API_KEY');
    const mailFrom = Deno.env.get('MAIL_FROM');
    const primaryOrigin =
      (Deno.env.get('PUBLIC_SITE_URL') || (Deno.env.get('ALLOWED_ORIGIN') || '').split(',')[0] || '').trim().replace(/\/$/, '');
    const verifyUrl = primaryOrigin
      ? `${primaryOrigin}/verify.html#token=${encodeURIComponent(verificationToken)}`
      : `${supabaseUrl.replace(/\/$/, '')}/functions/v1/verify-email?token=${encodeURIComponent(verificationToken)}`;

    let emailDelivery: 'sent' | 'failed' | 'not_configured' = 'not_configured';

    if (resendKey && mailFrom) {
      try {
        const mailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: mailFrom,
            to: [email],
            subject: 'Verify your collaborator testimonial — NILADRI.DEV',
            html: `<p>Hi ${escHtml(full_name)},</p><p>Please confirm your email address within 24 hours so your submission can be reviewed:</p><p><a href="${verifyUrl}" rel="noreferrer noopener">Confirm email verification</a></p>`,
          }),
        });
        emailDelivery = mailRes.ok ? 'sent' : 'failed';
      } catch {
        emailDelivery = 'failed';
      }
    }

    return Response.json(
      {
        id: inserted.id,
        status: 'PENDING',
        email_delivery: emailDelivery,
        message: 'Thank you for sharing your experience. Your submission has been received and is awaiting review.',
      },
      { status: 201, headers: HEADERS }
    );
  } catch {
    return Response.json({ error: 'Invalid request payload.' }, { status: 400, headers: HEADERS });
  }
});
