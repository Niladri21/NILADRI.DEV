# NILADRI.DEV — Supabase Production Deployment Guide

## 1. Prerequisites
- Supabase CLI (`npm install -g supabase` or `scoop install supabase`)
- A Supabase project created at https://supabase.com
- A Resend account with a verified sending domain (for verification emails)

## 2. Link Project & Push Database Migration
```bash
supabase login
supabase link --project-ref <YOUR_PROJECT_REF>
supabase db push
```
This applies `supabase/migrations/20261207000001_collaborators_schema.sql`, which configures:
- All 9 tables with least-privilege `GRANT`/`REVOKE` permissions and mandatory Row Level Security (RLS).
- Two isolated Storage buckets:
  - `submission-avatars` (`public = false`) — private staging for pending submission portraits.
  - `collaborator-avatars` (`public = true`, restricted to `published/*`) — approved collaborator portraits only.
- Atomic `public.approve_collaborator_submission` RPC (`SECURITY DEFINER`, `SET search_path = public`, executable **only** by `service_role`).
- Seed rows for the 4 core NILADRI.DEV projects.

## 3. Configure Required Edge Function Secrets
Never store these in frontend code. Set them in Supabase Secrets:
```bash
supabase secrets set \
  ALLOWED_ORIGIN="https://niladri-dev-gamma.vercel.app,http://localhost:5173" \
  PUBLIC_SITE_URL="https://niladri-dev-gamma.vercel.app" \
  IP_HASH_SALT="<random-64-char-hex-string>" \
  RESEND_API_KEY="<re_your_resend_api_key>" \
  MAIL_FROM="NILADRI.DEV <noreply@niladri.dev>"
```
(`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are automatically injected into Edge Functions by Supabase.)

- `PUBLIC_SITE_URL` builds fragment-based verification links (`https://niladri-dev-gamma.vercel.app/verify.html#token=...`) so tokens never travel in HTTP URL logs or `Referer` headers and cannot be auto-consumed by `GET` link scanners.

## 4. Deploy Edge Functions
```bash
supabase functions deploy submit-testimonial --no-verify-jwt
supabase functions deploy verify-email --no-verify-jwt
supabase functions deploy admin-moderate
```
- `submit-testimonial` (`POST` only): enforces `ALLOWED_ORIGIN`, honeypot, input/URL/magic-byte validation, IP + per-email rate limits, private avatar staging, and hashed 24h verification tokens.
- `verify-email` (two-step): `GET` renders a non-consuming confirmation page (`Referrer-Policy: no-referrer`, `Cache-Control: no-store`); only an explicit `POST` consumes the single-use token.
- `admin-moderate` (`POST` only): verifies Supabase Auth JWT + `public.admin_users` membership, promotes approved portraits from `submission-avatars` to `collaborator-avatars/published/*`, executes `approve_collaborator_submission` atomically (rolling back promoted storage files on error), and appends to `moderation_logs`.

## 5. Create Initial Administrator Account
1. In Supabase Dashboard → **Authentication → Users**, create your admin user (email/password).
2. Copy the user's `UUID` and run in SQL Editor:
```sql
insert into public.admin_users (user_id, role)
values ('<ADMIN_AUTH_USER_UUID>', 'admin')
on conflict (user_id) do update set role = 'admin';
```

## 6. Connect Frontend (Public Anon Key Only)
In `index.html`, `collaborator.html`, `admin.html`, and `verify.html` (before `<script type="module" ...>`), add:
```html
<script>
  window.__NILADRI_SUPABASE__ = {
    url: 'https://<YOUR_PROJECT_REF>.supabase.co',
    anonKey: '<YOUR_SUPABASE_ANON_KEY>'
  };
</script>
```
Deploy the static site to Vercel (`vercel.json` included) or Netlify (`_redirects` included) so `/collaborators/:slug`, `/admin/collaborators`, and `/verify-email` rewrite cleanly with `no-referrer` / `no-store` headers.
