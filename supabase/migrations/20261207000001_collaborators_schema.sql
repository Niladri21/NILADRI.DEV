-- NILADRI.DEV — People Behind the Builds
-- Phase 2: Complete PostgreSQL Schema, RLS Policies, Storage & Audit Trail

create extension if not exists "pgcrypto";

-- Controlled status lifecycle
do $$ begin
  create type public.submission_status as enum (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'NEEDS_CHANGES',
    'ARCHIVED'
  );
exception
  when duplicate_object then null;
end $$;

-- Shared updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- A. Admin authorization table (server-side role check)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'moderator' check (role in ('admin', 'moderator')),
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
  );
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

revoke all on function public.is_super_admin() from public;
grant execute on function public.is_super_admin() to authenticated, service_role;

-- D. Projects
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text not null default '',
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_projects_updated_at
before update on public.projects
for each row execute function public.set_updated_at();

-- A. Collaborators
create table if not exists public.collaborators (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  professional_role text not null check (char_length(trim(professional_role)) between 2 and 120),
  bio text not null default '',
  avatar_url text,
  portfolio_url text,
  github_url text,
  linkedin_url text,
  location text,
  is_published boolean not null default false,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_collaborators_updated_at
before update on public.collaborators
for each row execute function public.set_updated_at();

create index if not exists idx_collaborators_public
  on public.collaborators (is_published, is_archived, created_at desc);

-- C. Collaborator Submissions (private; never exposed to anon)
create table if not exists public.collaborator_submissions (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  professional_role text not null check (char_length(trim(professional_role)) between 2 and 120),
  project_id uuid references public.projects(id) on delete set null,
  review_text text not null check (char_length(trim(review_text)) between 20 and 1200),
  portfolio_url text,
  github_url text,
  linkedin_url text,
  avatar_path text,
  email_verified boolean not null default false,
  verification_token_hash text,
  verification_expires_at timestamptz,
  consent_to_publish boolean not null check (consent_to_publish = true),
  consent_to_links boolean not null default false,
  status public.submission_status not null default 'PENDING',
  ip_hash text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_submissions_status_created
  on public.collaborator_submissions (status, created_at desc);

create index if not exists idx_submissions_email_project
  on public.collaborator_submissions (lower(email), project_id, created_at desc);

create index if not exists idx_submissions_ip_created
  on public.collaborator_submissions (ip_hash, created_at desc);

-- B. Testimonials
create table if not exists public.testimonials (
  id uuid primary key default gen_random_uuid(),
  collaborator_id uuid not null references public.collaborators(id) on delete cascade,
  submission_id uuid unique references public.collaborator_submissions(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  review_text text not null check (char_length(trim(review_text)) between 20 and 1200),
  status public.submission_status not null default 'PENDING',
  is_featured boolean not null default false,
  consent_to_publish boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_testimonials_updated_at
before update on public.testimonials
for each row execute function public.set_updated_at();

create index if not exists idx_testimonials_public
  on public.testimonials (status, is_featured, published_at desc);

create index if not exists idx_testimonials_collaborator
  on public.testimonials (collaborator_id, status);

-- E. Collaborator Projects (many-to-many)
create table if not exists public.collaborator_projects (
  collaborator_id uuid not null references public.collaborators(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  role text not null default 'Collaborator',
  created_at timestamptz not null default now(),
  primary key (collaborator_id, project_id)
);

-- F. Spotlights
create table if not exists public.spotlights (
  id uuid primary key default gen_random_uuid(),
  collaborator_id uuid not null references public.collaborators(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 140),
  description text not null default '',
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create trigger trg_spotlights_updated_at
before update on public.spotlights
for each row execute function public.set_updated_at();

-- Ensure only one active spotlight at a time
create unique index if not exists idx_spotlights_single_active
  on public.spotlights (is_active)
  where is_active = true;

-- G. Moderation Logs (audit trail)
create table if not exists public.moderation_logs (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid references public.collaborator_submissions(id) on delete set null,
  admin_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_moderation_logs_created
  on public.moderation_logs (created_at desc);

-- Settings table for admin preferences
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ==================================================
-- ROW LEVEL SECURITY (MANDATORY ON ALL TABLES)
-- ==================================================
alter table public.admin_users enable row level security;
alter table public.projects enable row level security;
alter table public.collaborators enable row level security;
alter table public.collaborator_submissions enable row level security;
alter table public.testimonials enable row level security;
alter table public.collaborator_projects enable row level security;
alter table public.spotlights enable row level security;
alter table public.moderation_logs enable row level security;
alter table public.app_settings enable row level security;

-- Least-privilege table grants (defense-in-depth alongside RLS)
revoke all on
  public.admin_users,
  public.projects,
  public.collaborators,
  public.collaborator_submissions,
  public.testimonials,
  public.collaborator_projects,
  public.spotlights,
  public.moderation_logs,
  public.app_settings
from anon, authenticated;

grant select on
  public.projects,
  public.collaborators,
  public.testimonials,
  public.collaborator_projects,
  public.spotlights
to anon, authenticated;

grant select, insert, update, delete on
  public.projects,
  public.collaborators,
  public.testimonials,
  public.collaborator_projects,
  public.spotlights,
  public.app_settings,
  public.admin_users
to authenticated;

grant select, update on public.collaborator_submissions to authenticated;
-- moderation_logs is strictly append-only (no UPDATE or DELETE granted)
grant select, insert on public.moderation_logs to authenticated;

-- admin_users: admins/moderators can read; only super-admins (role = 'admin') can mutate
create policy "admin_users_admin_read"
  on public.admin_users for select
  using (public.is_admin());

create policy "admin_users_super_write"
  on public.admin_users for all
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- projects: public reads published; admins manage all
create policy "projects_public_read"
  on public.projects for select
  using (is_published = true);

create policy "projects_admin_all"
  on public.projects for all
  using (public.is_admin())
  with check (public.is_admin());

-- collaborators: public reads published & non-archived; admins manage all
create policy "collaborators_public_read"
  on public.collaborators for select
  using (is_published = true and is_archived = false);

create policy "collaborators_admin_all"
  on public.collaborators for all
  using (public.is_admin())
  with check (public.is_admin());

-- collaborator_submissions: NO anonymous access at all; admins only
-- Submissions are created exclusively via the validated Edge Function (service_role).
create policy "submissions_admin_read"
  on public.collaborator_submissions for select
  using (public.is_admin());

create policy "submissions_admin_update"
  on public.collaborator_submissions for update
  using (public.is_admin())
  with check (public.is_admin());

-- testimonials: public reads only APPROVED + consent_to_publish + published collaborator
create policy "testimonials_public_read"
  on public.testimonials for select
  using (
    status = 'APPROVED'
    and consent_to_publish = true
    and exists (
      select 1
      from public.collaborators c
      where c.id = collaborator_id
        and c.is_published = true
        and c.is_archived = false
    )
  );

create policy "testimonials_admin_all"
  on public.testimonials for all
  using (public.is_admin())
  with check (public.is_admin());

-- collaborator_projects: public reads for published collaborators
create policy "collab_projects_public_read"
  on public.collaborator_projects for select
  using (
    exists (
      select 1
      from public.collaborators c
      where c.id = collaborator_id
        and c.is_published = true
        and c.is_archived = false
    )
  );

create policy "collab_projects_admin_all"
  on public.collaborator_projects for all
  using (public.is_admin())
  with check (public.is_admin());

-- spotlights: public reads active & within schedule window for published collaborators
create policy "spotlights_public_read"
  on public.spotlights for select
  using (
    is_active = true
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
    and exists (
      select 1
      from public.collaborators c
      where c.id = collaborator_id
        and c.is_published = true
        and c.is_archived = false
    )
  );

create policy "spotlights_admin_all"
  on public.spotlights for all
  using (public.is_admin())
  with check (public.is_admin());

-- moderation_logs: admins only
create policy "moderation_logs_admin_read"
  on public.moderation_logs for select
  using (public.is_admin());

create policy "moderation_logs_admin_insert"
  on public.moderation_logs for insert
  with check (public.is_admin() and admin_id = auth.uid());

-- app_settings: admins only
create policy "app_settings_admin_all"
  on public.app_settings for all
  using (public.is_admin())
  with check (public.is_admin());

-- ==================================================
-- STORAGE BUCKETS & ISOLATED UPLOAD POLICIES
-- ==================================================
-- 1. Private staging bucket for pending submission portraits (NEVER publicly readable)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'submission-avatars',
  'submission-avatars',
  false,
  2097152, -- 2 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "submission_avatars_admin_read"
  on storage.objects for select
  using (bucket_id = 'submission-avatars' and public.is_admin());

create policy "submission_avatars_admin_delete"
  on storage.objects for delete
  using (bucket_id = 'submission-avatars' and public.is_admin());

-- 2. Public bucket exclusively for approved/published collaborator portraits
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'collaborator-avatars',
  'collaborator-avatars',
  true,
  2097152, -- 2 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "avatars_public_read"
  on storage.objects for select
  using (
    bucket_id = 'collaborator-avatars'
    and (storage.foldername(name))[1] = 'published'
  );

create policy "avatars_admin_write"
  on storage.objects for insert
  with check (
    bucket_id = 'collaborator-avatars'
    and (storage.foldername(name))[1] = 'published'
    and public.is_admin()
  );

create policy "avatars_admin_delete"
  on storage.objects for delete
  using (bucket_id = 'collaborator-avatars' and public.is_admin());

-- Atomic approval RPC: updates submission, creates collaborator, links project,
-- publishes testimonial, and writes audit log in a single transaction.
create or replace function public.approve_collaborator_submission(
  p_submission_id uuid,
  p_admin_id uuid,
  p_slug text,
  p_avatar_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.collaborator_submissions%rowtype;
  v_collab_id uuid;
begin
  if not exists (
    select 1 from public.admin_users where user_id = p_admin_id
  ) then
    raise exception 'Forbidden: caller is not an authorized admin';
  end if;

  select * into v_sub
  from public.collaborator_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'Submission not found';
  end if;

  if v_sub.status = 'APPROVED' then
    raise exception 'Submission already approved';
  end if;

  if v_sub.status = 'ARCHIVED' then
    raise exception 'Archived submission cannot be approved';
  end if;

  if not v_sub.email_verified then
    raise exception 'Email verification is required before approval';
  end if;

  update public.collaborator_submissions
  set status = 'APPROVED',
      reviewed_by = p_admin_id,
      reviewed_at = now(),
      rejection_reason = null,
      avatar_path = null
  where id = p_submission_id;

  insert into public.collaborators (
    slug, full_name, professional_role, bio, avatar_url,
    portfolio_url, github_url, linkedin_url, is_published
  )
  values (
    p_slug,
    v_sub.full_name,
    v_sub.professional_role,
    '',
    p_avatar_url,
    case when v_sub.consent_to_links then v_sub.portfolio_url else null end,
    case when v_sub.consent_to_links then v_sub.github_url else null end,
    case when v_sub.consent_to_links then v_sub.linkedin_url else null end,
    true
  )
  returning id into v_collab_id;

  if v_sub.project_id is not null then
    insert into public.collaborator_projects (collaborator_id, project_id, role)
    values (v_collab_id, v_sub.project_id, v_sub.professional_role)
    on conflict (collaborator_id, project_id) do nothing;
  end if;

  insert into public.testimonials (
    collaborator_id, submission_id, project_id, review_text,
    status, consent_to_publish, published_at
  )
  values (
    v_collab_id,
    v_sub.id,
    v_sub.project_id,
    v_sub.review_text,
    'APPROVED',
    v_sub.consent_to_publish,
    now()
  );

  insert into public.moderation_logs (
    submission_id, admin_id, action, metadata
  )
  values (
    v_sub.id,
    p_admin_id,
    'APPROVE',
    jsonb_build_object('previous_status', v_sub.status, 'next_status', 'APPROVED', 'collaborator_id', v_collab_id)
  );

  return v_collab_id;
end;
$$;

revoke all on function public.approve_collaborator_submission(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.approve_collaborator_submission(uuid, uuid, text, text) to service_role;

-- Seed NILADRI.DEV core projects
insert into public.projects (name, slug, description, is_published)
values
  ('PrivacyLens', 'privacylens', 'An AI-assisted digital privacy assessment platform.', true),
  ('GreenOps', 'greenops', 'Cloud monitoring and sustainability optimization.', true),
  ('Focul', 'focul', 'A productivity and routine tracking application.', true),
  ('Smart Rider Assistance Helmet', 'smart-rider-helmet', 'An IoT-based safety project.', true)
on conflict (slug) do nothing;
