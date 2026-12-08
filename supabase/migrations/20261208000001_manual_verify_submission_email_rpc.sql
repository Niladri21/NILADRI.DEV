-- Atomic manual email verification RPC for NILADRI.DEV Admin Moderation
-- Executes row lock, admin authorization check, submission verification update,
-- and moderation audit logging in a single PostgreSQL transaction.

create or replace function public.manual_verify_submission_email(
  p_submission_id uuid,
  p_admin_id uuid
)
returns jsonb
language plpgsql
security definer
SET search_path = ''
as $$
declare
  v_sub public.collaborator_submissions%rowtype;
  v_verified_at timestamptz := now();
begin
  if p_admin_id is null or not exists (
    select 1
    from public.admin_users
    where user_id = p_admin_id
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

  if v_sub.status <> 'PENDING' then
    raise exception 'Only pending submissions can be manually email-verified';
  end if;

  if v_sub.email_verified then
    raise exception 'Submission email is already verified';
  end if;

  update public.collaborator_submissions
  set email_verified = true,
      verification_token_hash = null,
      verification_expires_at = null
  where id = p_submission_id;

  insert into public.moderation_logs (
    submission_id,
    admin_id,
    action,
    reason,
    metadata
  )
  values (
    v_sub.id,
    p_admin_id,
    'MANUAL_VERIFY_EMAIL',
    null,
    jsonb_build_object(
      'verification_method', 'admin_manual',
      'previous_email_verified', false,
      'next_email_verified', true,
      'verified_at', v_verified_at
    )
  );

  return jsonb_build_object(
    'ok', true,
    'submission_id', v_sub.id,
    'status', v_sub.status,
    'email_verified', true,
    'verification_method', 'admin_manual',
    'verified_at', v_verified_at
  );
end;
$$;

revoke all on function public.manual_verify_submission_email(uuid, uuid) from public, anon, authenticated;
grant execute on function public.manual_verify_submission_email(uuid, uuid) to service_role;
