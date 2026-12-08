// Supabase Edge Function: admin-moderate
// Protected server-side moderation endpoint with explicit admin_users check,
// private->public avatar promotion on approval, rollback cleanup, and immutable audit logging.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { resolveCorsHeaders } from '../_shared/cors.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SEC_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function slugify(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'collaborator';
}

function contentTypeForExt(ext: string): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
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
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return Response.json({ error: 'Server configuration error.' }, { status: 500, headers: HEADERS });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return Response.json({ error: 'Unauthorized' }, { status: 401, headers: HEADERS });
    }

    // 1. Verify caller JWT against Supabase Auth
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401, headers: HEADERS });
    }

    // 2. Verify explicit server-side authorization in public.admin_users
    const adminClient = createClient(supabaseUrl, serviceKey);
    const { data: adminRow } = await adminClient
      .from('admin_users')
      .select('role')
      .eq('user_id', user.id)
      .single();

    if (!adminRow) {
      return Response.json({ error: 'Forbidden: admin role required' }, { status: 403, headers: HEADERS });
    }

    const { submission_id, action, reason } = await req.json();
    if (
      !UUID_RE.test(String(submission_id || '')) ||
      !['APPROVE', 'REJECT', 'NEEDS_CHANGES', 'ARCHIVE', 'MANUAL_VERIFY_EMAIL'].includes(action)
    ) {
      return Response.json({ error: 'Invalid moderation action.' }, { status: 400, headers: HEADERS });
    }
    if ((action === 'REJECT' || action === 'NEEDS_CHANGES') && !String(reason || '').trim()) {
      return Response.json({ error: 'A reason is required for rejection or change requests.' }, { status: 400, headers: HEADERS });
    }

    const { data: sub, error: subErr } = await adminClient
      .from('collaborator_submissions')
      .select('*')
      .eq('id', submission_id)
      .single();

    if (subErr || !sub) {
      return Response.json({ error: 'Submission not found.' }, { status: 404, headers: HEADERS });
    }
    if (sub.status === 'APPROVED') {
      return Response.json({ error: 'Approved submissions cannot be re-moderated. Manage the collaborator or testimonial directly.' }, { status: 409, headers: HEADERS });
    }
    if (sub.status === 'ARCHIVED' && action === 'APPROVE') {
      return Response.json({ error: 'Archived submissions cannot be approved.' }, { status: 409, headers: HEADERS });
    }
    if (action === 'MANUAL_VERIFY_EMAIL') {
      if (sub.status !== 'PENDING') {
        return Response.json(
          { error: 'Only pending submissions can be manually email-verified.' },
          { status: 409, headers: HEADERS }
        );
      }
      if (sub.email_verified) {
        return Response.json(
          { error: 'Submission email is already verified.' },
          { status: 409, headers: HEADERS }
        );
      }

      const { data: verified, error: rpcErr } = await adminClient.rpc(
        'manual_verify_submission_email',
        {
          p_submission_id: sub.id,
          p_admin_id: user.id,
        }
      );

      if (rpcErr) {
        const msg = String(rpcErr.message || '');
        if (/already verified/i.test(msg)) {
          return Response.json({ error: 'Submission email is already verified.' }, { status: 409, headers: HEADERS });
        }
        if (/only pending/i.test(msg)) {
          return Response.json({ error: 'Only pending submissions can be manually email-verified.' }, { status: 409, headers: HEADERS });
        }
        if (/not found/i.test(msg)) {
          return Response.json({ error: 'Submission not found.' }, { status: 404, headers: HEADERS });
        }
        if (/forbidden/i.test(msg)) {
          return Response.json({ error: 'Forbidden: admin role required' }, { status: 403, headers: HEADERS });
        }
        return Response.json({ error: 'Atomic manual email verification failed.' }, { status: 500, headers: HEADERS });
      }

      return Response.json(
        {
          ok: true,
          status: verified?.status || 'PENDING',
          email_verified: true,
          verification_method: verified?.verification_method || 'admin_manual',
        },
        { status: 200, headers: HEADERS }
      );
    }

    if (action === 'APPROVE' && !sub.email_verified) {
      return Response.json({ error: 'Email verification is required before approval.' }, { status: 409, headers: HEADERS });
    }

    const nextStatus =
      action === 'APPROVE' ? 'APPROVED' :
      action === 'REJECT' ? 'REJECTED' :
      action === 'NEEDS_CHANGES' ? 'NEEDS_CHANGES' : 'ARCHIVED';

    if (action === 'APPROVE') {
      const slug = `${slugify(sub.full_name)}-${sub.id.slice(0, 6)}`;
      let avatarUrl: string | null = null;
      let promotedPath: string | null = null;

      // Promote private staging portrait (`submission-avatars`) -> public `collaborator-avatars/published/*`
      if (sub.avatar_path) {
        const { data: blob, error: dlErr } = await adminClient.storage
          .from('submission-avatars')
          .download(sub.avatar_path);
        if (dlErr || !blob) {
          return Response.json({ error: 'Failed to retrieve staged portrait for approval.' }, { status: 500, headers: HEADERS });
        }
        const extMatch = String(sub.avatar_path).match(/\.(png|webp|jpg|jpeg)$/i);
        const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
        promotedPath = `published/${crypto.randomUUID()}.${ext}`;

        const bytes = new Uint8Array(await blob.arrayBuffer());
        const { error: pubUpErr } = await adminClient.storage
          .from('collaborator-avatars')
          .upload(promotedPath, bytes, { contentType: contentTypeForExt(ext), upsert: false });

        if (pubUpErr) {
          return Response.json({ error: 'Failed to publish collaborator portrait.' }, { status: 500, headers: HEADERS });
        }
        avatarUrl = adminClient.storage.from('collaborator-avatars').getPublicUrl(promotedPath).data.publicUrl;
      }

      const { error: rpcErr } = await adminClient.rpc('approve_collaborator_submission', {
        p_submission_id: sub.id,
        p_admin_id: user.id,
        p_slug: slug,
        p_avatar_url: avatarUrl,
      });

      if (rpcErr) {
        if (promotedPath) {
          await adminClient.storage.from('collaborator-avatars').remove([promotedPath]).catch(() => null);
        }
        return Response.json({ error: 'Atomic approval failed.' }, { status: 500, headers: HEADERS });
      }

      // Remove private staging object after successful DB commit
      if (sub.avatar_path) {
        await adminClient.storage.from('submission-avatars').remove([sub.avatar_path]).catch(() => null);
      }

      return Response.json({ ok: true, status: 'APPROVED' }, { status: 200, headers: HEADERS });
    }

    const clearAvatar = action === 'REJECT' || action === 'ARCHIVE';
    const { error: updErr } = await adminClient
      .from('collaborator_submissions')
      .update({
        status: nextStatus,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        rejection_reason: reason ? String(reason).trim() : null,
        ...(clearAvatar ? { avatar_path: null } : {}),
      })
      .eq('id', submission_id);

    if (updErr) {
      return Response.json({ error: 'Failed to update submission status.' }, { status: 500, headers: HEADERS });
    }

    if (clearAvatar && sub.avatar_path) {
      await adminClient.storage.from('submission-avatars').remove([sub.avatar_path]).catch(() => null);
    }

    const { error: logErr } = await adminClient.from('moderation_logs').insert({
      submission_id: sub.id,
      admin_id: user.id,
      action,
      reason: reason ? String(reason).trim() : null,
      metadata: { previous_status: sub.status, next_status: nextStatus },
    });

    if (logErr) {
      return Response.json({ error: 'Failed to record moderation audit log.' }, { status: 500, headers: HEADERS });
    }

    return Response.json({ ok: true, status: nextStatus }, { status: 200, headers: HEADERS });
  } catch {
    return Response.json({ error: 'Moderation request failed.' }, { status: 400, headers: HEADERS });
  }
});
