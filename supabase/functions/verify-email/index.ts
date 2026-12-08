// Supabase Edge Function: verify-email
// Two-step verification:
// - GET NEVER consumes a token (protects against email link scanners/prefetchers);
//   it renders a zero-external-asset, no-referrer confirmation page that submits via POST.
// - POST validates and atomically consumes the single-use hashed token before expiry.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { resolveCorsHeaders } from '../_shared/cors.ts';

const UUID_TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SECURITY_HEADERS: Record<string, string> = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

const HTML_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function renderHtmlPage(title: string, bodyHtml: string, status = 200, extraHeaders: Record<string, string> = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escHtml(title)} — NILADRI.DEV</title><style>body{margin:0;background:#100F10;color:#D8C1AD;font:16px/1.6 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px}.box{max-width:460px;width:100%;background:#191719;border:1px solid rgba(216,193,173,.2);padding:32px;border-radius:4px;text-align:center}h1{font-weight:400;margin:8px 0 12px}p{color:#AAA6A3;margin:0 0 20px}button{background:#B7FF5A;color:#100F10;border:0;padding:12px 24px;font:600 .85rem monospace;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;border-radius:2px}</style></head><body><div class="box">${bodyHtml}</div></body></html>`;
  return new Response(html, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      ...extraHeaders,
      'Content-Security-Policy': HTML_CSP,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

function isSelfFormPost(req: Request): boolean {
  const ct = (req.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/x-www-form-urlencoded')) return false;
  const origin = req.headers.get('Origin');
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  if (!origin || !supabaseUrl) return false;
  try {
    return origin === new URL(supabaseUrl).origin;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  const selfForm = req.method === 'POST' && isSelfFormPost(req);
  const cors = resolveCorsHeaders(req, 'POST, GET, OPTIONS', true);
  const baseHeaders = { ...SECURITY_HEADERS, ...cors.headers };

  if (!cors.ok && !selfForm) {
    return Response.json({ error: 'Origin not allowed' }, { status: 403, headers: baseHeaders });
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: baseHeaders });

  // Step 1: GET renders a non-consuming confirmation landing page and scrubs query string from history.
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const token = (url.searchParams.get('token') || '').trim();
    if (!token || !UUID_TOKEN_RE.test(token)) {
      return renderHtmlPage(
        'Invalid Verification Link',
        '<h1>Invalid verification link</h1><p>The verification token is missing or malformed.</p>',
        400,
        cors.headers
      );
    }

    return renderHtmlPage(
      'Confirm Email Verification',
      `<div style="font:12px monospace;color:#B7FF5A;letter-spacing:.1em">NILADRI.DEV</div>
       <h1>Confirm your email</h1>
       <p>Click below to verify your email address so your testimonial can be reviewed.</p>
       <form method="POST" action="">
         <input type="hidden" name="token" value="${escHtml(token)}">
         <button type="submit">Confirm verification</button>
       </form>
       <script>try{history.replaceState(null,'',location.pathname)}catch(e){}</script>`,
      200,
      cors.headers
    );
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: baseHeaders });
  }

  // Step 2: Explicit POST consumes the token (never via query string).
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return Response.json({ error: 'Server configuration error.' }, { status: 500, headers: baseHeaders });
  }

  try {
    const ct = (req.headers.get('content-type') || '').toLowerCase();
    let token = '';
    let wantsHtml = false;

    if (ct.includes('application/x-www-form-urlencoded')) {
      const form = new URLSearchParams(await req.text());
      token = (form.get('token') || '').trim();
      wantsHtml = true;
    } else {
      const body = await req.json();
      token = String(body?.token || '').trim();
    }

    if (!token || !UUID_TOKEN_RE.test(token)) {
      return wantsHtml
        ? renderHtmlPage('Verification Failed', '<h1>Invalid token</h1><p>Please check your verification email.</p>', 400, cors.headers)
        : Response.json({ error: 'Missing or invalid verification token.' }, { status: 400, headers: baseHeaders });
    }

    const tokenHash = await sha256Hex(token);
    const supabase = createClient(supabaseUrl, serviceKey);

    const { data, error } = await supabase
      .from('collaborator_submissions')
      .update({
        email_verified: true,
        verification_token_hash: null,
        verification_expires_at: null,
      })
      .eq('verification_token_hash', tokenHash)
      .eq('email_verified', false)
      .gt('verification_expires_at', new Date().toISOString())
      .select('id, status')
      .single();

    if (error || !data) {
      return wantsHtml
        ? renderHtmlPage('Link Expired or Used', '<h1>Link expired or already used</h1><p>This verification token is no longer valid.</p>', 404, cors.headers)
        : Response.json({ error: 'Invalid or expired verification token.' }, { status: 404, headers: baseHeaders });
    }

    if (wantsHtml) {
      return renderHtmlPage(
        'Email Verified',
        '<h1>Email verified</h1><p>Thank you. Your submission has been verified and is awaiting moderation review.</p>',
        200,
        cors.headers
      );
    }

    return Response.json({ verified: true, status: data.status }, { status: 200, headers: baseHeaders });
  } catch {
    return Response.json({ error: 'Verification failed.' }, { status: 400, headers: baseHeaders });
  }
});
