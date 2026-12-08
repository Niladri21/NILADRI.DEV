import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Mock minimal localStorage for Node test environment
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear(),
};

const configMod = await import('../data/collaboratorConfig.js');
const { COLLABORATOR_CONFIG, normalizeSupabaseUrl } = configMod;
const { getSupabaseClient, setSupabaseClientForTests } = await import('../services/supabaseClient.js');
const { filterCollaborators, fetchPublishedCollaborators, fetchCollaboratorBySlug } = await import(
  '../services/collaboratorService.js'
);
const { validateSubmission, validateAvatarFile, submitTestimonial, verifySubmissionEmail } = await import(
  '../services/submissionService.js'
);
const {
  evaluatePasswordStrength,
  getAdminSession,
  getPasswordResetRedirectUrl,
  manuallyVerifySubmissionEmail,
  moderateSubmission,
  requestPasswordReset,
  resetPasswordCooldownForTests,
  signInAdmin,
  updateRecoveredPassword,
  validateNewPassword,
  validateResetEmail,
} = await import('../services/moderationService.js');

test('PUBLIC: unpublished and archived collaborators remain hidden', () => {
  const sample = [
    { id: '1', full_name: 'Alice', professional_role: 'Engineer', is_published: true, is_archived: false, projects: [{ slug: 'privacylens', name: 'PrivacyLens' }] },
    { id: '2', full_name: 'Bob', professional_role: 'Designer', is_published: false, is_archived: false, projects: [] },
    { id: '3', full_name: 'Carol', professional_role: 'DevOps', is_published: true, is_archived: true, projects: [] },
  ];
  const visible = filterCollaborators(sample, {});
  assert.equal(visible.length, 1);
  assert.equal(visible[0].full_name, 'Alice');
});

test('PUBLIC: search, role filter, and project filter work accurately', () => {
  const sample = [
    {
      id: '1',
      full_name: 'Aarav Sen',
      professional_role: 'Cloud Architect',
      bio: 'Distributed systems',
      is_published: true,
      is_archived: false,
      projects: [{ slug: 'greenops', name: 'GreenOps' }],
      testimonials: [{ review_text: 'Great sustainability focus.' }],
    },
    {
      id: '2',
      full_name: 'Riya Das',
      professional_role: 'Security Analyst',
      bio: 'AppSec',
      is_published: true,
      is_archived: false,
      projects: [{ slug: 'privacylens', name: 'PrivacyLens' }],
      testimonials: [{ review_text: 'Sharp privacy instincts.' }],
    },
  ];

  assert.equal(filterCollaborators(sample, { search: 'sustainability' }).length, 1);
  assert.equal(filterCollaborators(sample, { role: 'Security Analyst' })[0].full_name, 'Riya Das');
  assert.equal(filterCollaborators(sample, { project: 'greenops' })[0].full_name, 'Aarav Sen');
});

test('PUBLIC: Supabase service normalizes collaborator relations and strips unapproved testimonials', async () => {
  const row = {
    id: 'c1',
    slug: 'riya-das',
    full_name: 'Riya Das',
    professional_role: 'Security Analyst',
    bio: 'AppSec',
    is_published: true,
    is_archived: false,
    collaborator_projects: [{ role: 'Security Reviewer', projects: { id: 'p1', name: 'PrivacyLens', slug: 'privacylens' } }],
    testimonials: [
      { id: 't1', review_text: 'Approved review.', status: 'APPROVED', consent_to_publish: true, projects: { name: 'PrivacyLens' } },
      { id: 't2', review_text: 'Pending secret review.', status: 'PENDING', consent_to_publish: true, projects: { name: 'PrivacyLens' } },
      { id: 't3', review_text: 'Unconsented review.', status: 'APPROVED', consent_to_publish: false, projects: { name: 'PrivacyLens' } },
    ],
  };

  setSupabaseClientForTests({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: async () => ({ data: [row], error: null }),
            eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }),
            maybeSingle: async () => ({ data: row, error: null }),
          }),
        }),
      }),
    }),
  });

  const res = await fetchPublishedCollaborators();
  assert.equal(res.data.length, 1);
  assert.equal(res.data[0].testimonials.length, 1);
  assert.equal(res.data[0].testimonials[0].review_text, 'Approved review.');
  assert.equal(res.data[0].projects[0].slug, 'privacylens');

  const profile = await fetchCollaboratorBySlug('riya-das');
  assert.equal(profile.data.slug, 'riya-das');
  setSupabaseClientForTests(null);
});

test('SUBMISSIONS: rejects invalid email, missing consent, invalid URLs, short review, and honeypot', () => {
  const base = {
    full_name: 'Test User',
    email: 'test@example.com',
    professional_role: 'Developer',
    project_id: '11111111-1111-4111-8111-111111111101',
    review_text: 'Building together was an inspiring and focused experience from day one.',
    consent_to_publish: true,
    consent_to_links: false,
  };

  assert.equal(validateSubmission(base).valid, true);
  assert.equal(validateSubmission({ ...base, email: 'not-an-email' }).valid, false);
  assert.equal(validateSubmission({ ...base, consent_to_publish: false }).valid, false);
  assert.equal(validateSubmission({ ...base, portfolio_url: 'javascript:alert(1)' }).valid, false);
  assert.equal(validateSubmission({ ...base, review_text: 'Too short' }).valid, false);
  assert.equal(validateSubmission({ ...base, website_hp: 'bot-filled' }).valid, false);
});

test('SUBMISSIONS: avatar validation enforces MIME type and 2MB size limit', () => {
  assert.equal(validateAvatarFile({ type: 'image/png', size: 500_000 }).valid, true);
  assert.equal(validateAvatarFile({ type: 'image/svg+xml', size: 1000 }).valid, false);
  assert.equal(validateAvatarFile({ type: 'image/jpeg', size: 3 * 1024 * 1024 }).valid, false);
});

test('SUBMISSIONS & VERIFICATION: Edge Functions receive publishable key, return PENDING, and enforce errors', async () => {
  const validProjectUuid = 'f1262daf-e2d1-4db9-8035-9d9490b9b2d8';
  const payload = {
    full_name: 'Test Collaborator',
    email: 'a@example.com',
    professional_role: 'Engineer',
    project_id: validProjectUuid,
    review_text: 'Working with Niladri on this build was seamless, thoughtful, and impactful.',
    consent_to_publish: true,
  };

  let capturedCall = null;
  const okFetch = async (url, opts) => {
    capturedCall = { url, opts };
    return {
      ok: true,
      status: 201,
      json: async () => ({
        id: '00000000-0000-4000-8000-000000000001',
        status: 'PENDING',
        email_delivery: 'sent',
        message: 'Thank you for sharing your experience. Your submission has been received and is awaiting review.',
      }),
    };
  };

  const first = await submitTestimonial(payload, okFetch);
  assert.equal(first.status, 'PENDING');
  assert.equal(capturedCall.url, `${COLLABORATOR_CONFIG.supabaseUrl}/functions/v1/submit-testimonial`);
  assert.equal(capturedCall.opts.headers.apikey, COLLABORATOR_CONFIG.supabasePublishableKey);
  assert.equal(capturedCall.opts.headers.Authorization, undefined);

  // Duplicate 409 from Edge Function
  const dupFetch = async () => ({ ok: false, status: 409, json: async () => ({ error: 'A submission for this email and project was already received.' }) });
  await assert.rejects(() => submitTestimonial(payload, dupFetch), /already received/i);

  // Rate limit 429 from Edge Function
  const rlFetch = async () => ({ ok: false, status: 429, json: async () => ({ error: 'Too many submissions. Please try again later.' }) });
  await assert.rejects(() => submitTestimonial(payload, rlFetch), /too many submissions/i);

  // Email verification POST via verify-email Edge Function
  await assert.rejects(() => verifySubmissionEmail('not-a-uuid', okFetch), /invalid verification token/i);
  let verifyCall = null;
  const verRes = await verifySubmissionEmail('f1262daf-e2d1-4db9-8035-9d9490b9b2d8', async (url, opts) => {
    verifyCall = { url, opts };
    return { ok: true, status: 200, json: async () => ({ verified: true, status: 'PENDING' }) };
  });
  assert.equal(verRes.verified, true);
  assert.equal(verifyCall.url, `${COLLABORATOR_CONFIG.supabaseUrl}/functions/v1/verify-email`);
  assert.equal(verifyCall.opts.referrerPolicy, 'no-referrer');
});

test('ADMIN & CONFIG: centralized publishable config, zero mocks, and server-verified admin moderation', async () => {
  assert.equal(normalizeSupabaseUrl('https://pbaraynromghuhjwgeca.supabase.co/rest/v1/'), 'https://pbaraynromghuhjwgeca.supabase.co');
  assert.equal(COLLABORATOR_CONFIG.supabaseUrl, 'https://pbaraynromghuhjwgeca.supabase.co');
  assert.ok(COLLABORATOR_CONFIG.supabasePublishableKey.startsWith('sb_publishable_'));
  assert.equal('DEV_PLACEHOLDER_COLLABORATORS' in configMod, false, 'Mock collaborators must not exist');
  assert.equal('DEV_PLACEHOLDER_SPOTLIGHT' in configMod, false, 'Mock spotlight must not exist');

  // Non-admin user is rejected and signed out
  let signedOut = false;
  setSupabaseClientForTests({
    auth: {
      signInWithPassword: async () => ({ data: { user: { id: 'u1' } }, error: null }),
      signOut: async () => { signedOut = true; },
      getSession: async () => ({ data: { session: null }, error: null }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  });
  await assert.rejects(() => signInAdmin('user@example.com', 'pw'), /forbidden/i);
  assert.equal(signedOut, true);

  // Authorized admin sends Bearer JWT + publishable apikey to admin-moderate
  setSupabaseClientForTests({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'admin-jwt-token', user: { id: 'admin-1', email: 'admin@niladri.dev' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: 'admin-1', email: 'admin@niladri.dev' } }, error: null }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: 'admin' }, error: null }) }) }) }),
  });

  const session = await getAdminSession();
  assert.equal(session.role, 'admin');

  let modCall = null;
  await moderateSubmission(
    { submissionId: 'f1262daf-e2d1-4db9-8035-9d9490b9b2d8', action: 'APPROVE' },
    async (url, opts) => {
      modCall = { url, opts };
      return { ok: true, status: 200, json: async () => ({ ok: true, status: 'APPROVED' }) };
    }
  );
  assert.equal(modCall.url, `${COLLABORATOR_CONFIG.supabaseUrl}/functions/v1/admin-moderate`);
  assert.equal(modCall.opts.headers.Authorization, 'Bearer admin-jwt-token');
  assert.equal(modCall.opts.headers.apikey, COLLABORATOR_CONFIG.supabasePublishableKey);
  setSupabaseClientForTests(null);
});

test('SECURITY: no service_role secrets exist in frontend files', () => {
  const frontendFiles = [
    'index.html',
    'collaborator.html',
    'admin.html',
    'verify.html',
    'reset-password.html',
    'script.js',
    'collaborators.js',
    'collaborator-profile.js',
    'admin.js',
    'reset-password.js',
    'theme.js',
    'data/collaboratorConfig.js',
    'services/supabaseClient.js',
    'services/collaboratorService.js',
    'services/submissionService.js',
    'services/moderationService.js',
    'services/spotlightService.js',
    'animations/collaboratorAnimations.js',
    'animations/atmosphere.js',
  ];

  for (const rel of frontendFiles) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.equal(/SUPABASE_SERVICE_ROLE_KEY/i.test(content), false, `Secret key reference in ${rel}`);
    assert.equal(/sb_secret_/i.test(content), false, `Supabase secret key in ${rel}`);
    assert.equal(/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(content), false, `Hardcoded JWT in ${rel}`);
    if (rel !== 'data/collaboratorConfig.js') {
      assert.equal(content.includes('pbaraynromghuhjwgeca'), false, `Credentials must be centralized in collaboratorConfig.js, found in ${rel}`);
      assert.equal(content.includes('sb_publishable_'), false, `Publishable key must not be duplicated in ${rel}`);
    }
  }
});

test('SECURITY: SQL migration enables RLS on all tables and isolates private submissions', () => {
  const sql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/20261207000001_collaborators_schema.sql'),
    'utf8'
  );
  const tables = [
    'admin_users',
    'projects',
    'collaborators',
    'collaborator_submissions',
    'testimonials',
    'collaborator_projects',
    'spotlights',
    'moderation_logs',
    'app_settings',
  ];
  for (const t of tables) {
    assert.ok(sql.includes(`alter table public.${t} enable row level security`), `Missing RLS on ${t}`);
  }
  assert.equal(/create policy.*on public\.collaborator_submissions for insert/i.test(sql), false);
  assert.ok(sql.includes('verification_expires_at timestamptz'), 'Missing token expiry column');
  assert.ok(sql.includes('approve_collaborator_submission'), 'Missing atomic approval RPC');
});

test('SECURITY & FUNCTIONAL: Edge Functions enforce token expiry and atomic approval', () => {
  const verifyFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/verify-email/index.ts'), 'utf8');
  const modFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/admin-moderate/index.ts'), 'utf8');
  assert.ok(verifyFn.includes('verification_expires_at'), 'verify-email must check token expiry');
  assert.ok(modFn.includes("rpc('approve_collaborator_submission'"), 'admin-moderate must use atomic RPC');
});

test('UI & ROUTING: ScrollTrigger refresh, .ml light-mode contrast, and static rewrites exist', () => {
  const anim = fs.readFileSync(path.join(rootDir, 'animations/collaboratorAnimations.js'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const spot = fs.readFileSync(path.join(rootDir, 'services/spotlightService.js'), 'utf8');
  const vercel = fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8');
  assert.ok(anim.includes('ScrollTrigger.refresh()'), 'Missing ScrollTrigger.refresh() after async render');
  assert.ok(/\.ml\s*\{[^}]*color:\s*#D8C1AD/s.test(css), 'Missing explicit light-mode contrast color on .ml');
  assert.equal((spot.match(/\.or\(/g) || []).length, 0, 'Duplicate .or() calls overwrite PostgREST filter');
  assert.ok(vercel.includes('/collaborators/:slug'), 'Missing clean route rewrite for collaborator profiles');
});

test('SECURITY GATE: RPC revokes public execute, CORS has no wildcard fallback, and admin requires verified email', () => {
  const sql = fs.readFileSync(path.join(rootDir, 'supabase/migrations/20261207000001_collaborators_schema.sql'), 'utf8');
  const cors = fs.readFileSync(path.join(rootDir, 'supabase/functions/_shared/cors.ts'), 'utf8');
  const subFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/submit-testimonial/index.ts'), 'utf8');
  const verFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/verify-email/index.ts'), 'utf8');
  const modFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/admin-moderate/index.ts'), 'utf8');

  assert.ok(sql.includes('revoke all on function public.approve_collaborator_submission'), 'RPC must revoke PUBLIC/anon/authenticated execute');
  assert.ok(sql.includes('grant execute on function public.approve_collaborator_submission(uuid, uuid, text, text) to service_role'), 'RPC must grant execute only to service_role');
  assert.equal(/Access-Control-Allow-Origin['":\s]+\*/.test(cors), false, 'CORS helper must not use wildcard *');
  assert.equal(/Access-Control-Allow-Origin['":\s]+\*/.test(subFn), false, 'submit-testimonial must not use wildcard *');
  assert.equal(/Access-Control-Allow-Origin['":\s]+\*/.test(verFn), false, 'verify-email must not use wildcard *');
  assert.equal(/Access-Control-Allow-Origin['":\s]+\*/.test(modFn), false, 'admin-moderate must not use wildcard *');
  assert.ok(verFn.includes(".eq('email_verified', false)"), 'verify-email must guard against token reuse');
  assert.ok(modFn.includes('!sub.email_verified'), 'admin-moderate must require email verification before approval');
});

test('ATMOSPHERE: living background supports dark/light themes, reduced motion, non-blocking layers, and no blur animations', async () => {
  const css = fs.readFileSync(path.join(rootDir, 'atmosphere.css'), 'utf8');
  const js = fs.readFileSync(path.join(rootDir, 'animations/atmosphere.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // Theme & layers check
  assert.ok(css.includes('.atmo-orb.o1') && css.includes('.atmo-orb.o2') && css.includes('.atmo-orb.o3'), 'Missing living light orbs');
  assert.ok(css.includes(':root[data-theme="light"] .atmo-orb.o1'), 'Missing light-theme orb adaptation');
  assert.ok(css.includes(':root[data-theme="light"] .atmo-cursor'), 'Missing light-theme cursor adaptation');
  assert.ok(css.includes('.atmo-grain'), 'Missing subtle film-grain layer');
  assert.ok(css.includes('.stage::before'), 'Missing ID card ambient halo');
  assert.ok(css.includes('prefers-reduced-motion: reduce'), 'Missing reduced-motion CSS fallback');
  assert.ok(css.includes('(pointer: coarse)'), 'Missing touch-device cursor disablement');
  assert.equal(/filter\s*:\s*blur\(/i.test(css), false, 'Avoid expensive CSS blur filter animations');

  // Lifecycle & cleanup checks
  assert.ok(js.includes('cancelAnimationFrame'), 'Cursor rAF loop must clean up / auto-sleep');
  assert.ok(js.includes('gsapCtx.revert()'), 'GSAP ScrollTrigger context must revert cleanly');
  assert.ok(indexHtml.includes('atmosphere.css') && indexHtml.includes('animations/atmosphere.js'), 'index.html must load atmosphere CSS & JS');

  const mod = await import('../animations/atmosphere.js');
  assert.equal(typeof mod.initAtmosphere, 'function');
  assert.equal(typeof mod.destroyAtmosphere, 'function');
});

test('PRE-DEPLOYMENT GATE: GET verify-email is non-consuming, tokens do not leak, and private avatars are isolated', () => {
  const sql = fs.readFileSync(path.join(rootDir, 'supabase/migrations/20261207000001_collaborators_schema.sql'), 'utf8');
  const subFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/submit-testimonial/index.ts'), 'utf8');
  const verFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/verify-email/index.ts'), 'utf8');
  const modFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/admin-moderate/index.ts'), 'utf8');
  const verHtml = fs.readFileSync(path.join(rootDir, 'verify.html'), 'utf8');
  const deployDoc = fs.readFileSync(path.join(rootDir, 'supabase/DEPLOYMENT.md'), 'utf8');

  // 1. GET in verify-email returns confirmation landing page BEFORE any DB .update()
  const getIdx = verFn.indexOf("if (req.method === 'GET')");
  const postGuardIdx = verFn.indexOf("if (req.method !== 'POST')");
  const updateIdx = verFn.indexOf('.update({');
  assert.ok(getIdx !== -1 && postGuardIdx > getIdx && updateIdx > postGuardIdx, 'GET must return before DB token consumption');

  // 2. Token privacy: no-referrer, no-store, fragment URL, history scrubbing, escaped email HTML
  assert.ok(verFn.includes("'Referrer-Policy': 'no-referrer'") && verFn.includes('no-store'), 'verify-email must set no-referrer and no-store');
  assert.ok(verHtml.includes('content="no-referrer"') && verHtml.includes('history.replaceState'), 'verify.html must enforce no-referrer and scrub URL');
  assert.ok(subFn.includes('/verify.html#token='), 'Verification emails must prefer URL fragment #token= to avoid HTTP URL logs');
  assert.ok(subFn.includes('escHtml(full_name)'), 'Email HTML must escape full_name');
  assert.equal(/verificationToken\s*[,}]/.test(subFn.slice(subFn.indexOf('return Response.json('))), false, 'submit-testimonial must never return raw token in response');

  // 3 & 4. Private submission-avatars vs public collaborator-avatars/published/* + SQL table grants
  assert.ok(sql.includes("'submission-avatars'") && sql.includes('false,'), 'Private submission-avatars bucket must be public = false');
  assert.ok(sql.includes("(storage.foldername(name))[1] = 'published'"), 'Public collaborator-avatars must restrict reads to published/*');
  assert.ok(subFn.includes(".from('submission-avatars')") && !subFn.includes(".from('collaborator-avatars')"), 'Pending submissions must upload only to private submission-avatars');
  assert.ok(modFn.includes(".from('submission-avatars')") && modFn.includes('published/'), 'Approval must promote portrait from submission-avatars to collaborator-avatars/published/*');
  assert.ok(sql.includes('grant select, insert on public.moderation_logs to authenticated'), 'moderation_logs must be append-only');
  assert.ok(sql.includes('if not v_sub.email_verified then'), 'Approval RPC must enforce email_verified inside SQL');

  // 7. Deployment guide completeness
  assert.ok(deployDoc.includes('PUBLIC_SITE_URL') && deployDoc.includes('IP_HASH_SALT') && deployDoc.includes('ALLOWED_ORIGIN'), 'DEPLOYMENT.md must list all required secrets');
});

test('POLISH FIXES: concurrent getSupabaseClient reuses in-flight promise, html/body clip overflow-x, and chapters are sequential', async () => {
  setSupabaseClientForTests(null);
  let createCalls = 0;
  const fakeLoader = async () => {
    await new Promise(r => setTimeout(r, 15));
    return {
      createClient: (url, key) => {
        createCalls += 1;
        return { url, key, instanceId: createCalls };
      },
    };
  };

  const [c1, c2, c3] = await Promise.all([
    getSupabaseClient(fakeLoader),
    getSupabaseClient(fakeLoader),
    getSupabaseClient(fakeLoader),
  ]);
  assert.equal(createCalls, 1, 'Concurrent getSupabaseClient calls must share a single createClient call');
  assert.strictEqual(c1, c2);
  assert.strictEqual(c2, c3);
  setSupabaseClientForTests(null);

  const styles = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const atmo = fs.readFileSync(path.join(rootDir, 'atmosphere.css'), 'utf8');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  assert.ok(/html\s*\{[^}]*overflow-x:\s*clip/s.test(styles), 'html must clip horizontal overflow');
  assert.ok(/body\s*\{[^}]*overflow-x:\s*clip/s.test(styles), 'body must clip horizontal overflow');
  assert.ok(atmo.includes('min(420px, 88vw)'), '.stage::before width must fit mobile viewports');

  const expectedChapters = [
    'Chapter 02 — About',
    'Chapter 03 — Selected projects',
    'Chapter 04 — People Behind the Builds',
    'Chapter 05 — Journey',
    'Chapter 06 — Achievements',
    'Chapter 07 — Technologies',
    'Chapter 08 — Contact',
  ];
  for (const ch of expectedChapters) {
    assert.ok(html.includes(ch), `Missing sequential chapter label: ${ch}`);
  }
  assert.equal(html.includes('Chapter 04 — Journey'), false, 'Duplicate Chapter 04 on Journey must be removed');
});

test('VERCEL DEPLOYMENT READINESS: nested rewrite asset paths, ignore files, production origin, and zero localhost leaks', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
  const vercelignore = fs.readFileSync(path.join(rootDir, '.vercelignore'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. vercel.json rewrites
  const sources = vercelCfg.rewrites.map(r => r.source);
  assert.ok(sources.some(s => s.startsWith('/collaborators/:slug')), 'Missing /collaborators/:slug rewrite');
  assert.ok(sources.includes('/admin/collaborators'), 'Missing /admin/collaborators rewrite');
  assert.ok(sources.includes('/verify-email'), 'Missing /verify-email rewrite');

  // 2. Nested rewrite HTML pages must use root-absolute asset paths so /collaborators/:slug and /admin/collaborators resolve CSS/JS
  for (const page of ['collaborator.html', 'admin.html', 'verify.html']) {
    const content = fs.readFileSync(path.join(rootDir, page), 'utf8');
    assert.ok(content.includes('src="/theme.js"'), `${page} must load /theme.js via root-absolute path`);
    assert.ok(content.includes('href="/styles.css"'), `${page} must load /styles.css via root-absolute path`);
    assert.ok(content.includes('href="/collaborators.css"'), `${page} must load /collaborators.css via root-absolute path`);
    assert.ok(content.includes('href="/atmosphere.css"'), `${page} must load /atmosphere.css via root-absolute path`);
  }

  // 3. .gitignore & .vercelignore coverage
  for (const pat of ['.vercel', '.env', '.env.*', 'node_modules/', 'supabase/.temp/']) {
    assert.ok(gitignore.includes(pat), `.gitignore must exclude ${pat}`);
  }
  for (const pat of ['node_modules', 'supabase', 'tests']) {
    assert.ok(vercelignore.includes(pat), `.vercelignore must exclude ${pat} from public static upload`);
  }

  // 4. Production origin & zero hardcoded localhost/secrets in frontend files
  assert.equal(COLLABORATOR_CONFIG.productionOrigin, 'https://niladri-dev-gamma.vercel.app');
  assert.ok(indexHtml.includes('href="https://niladri-dev-gamma.vercel.app/"'), 'index.html must reference production canonical origin');

  const prodFiles = [
    'index.html',
    'collaborator.html',
    'admin.html',
    'verify.html',
    'reset-password.html',
    'styles.css',
    'collaborators.css',
    'atmosphere.css',
    'script.js',
    'collaborators.js',
    'collaborator-profile.js',
    'admin.js',
    'reset-password.js',
    'theme.js',
    'data/collaboratorConfig.js',
    'services/supabaseClient.js',
    'services/collaboratorService.js',
    'services/submissionService.js',
    'services/moderationService.js',
    'services/spotlightService.js',
    'animations/collaboratorAnimations.js',
    'animations/atmosphere.js',
  ];
  for (const rel of prodFiles) {
    const c = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.equal(/localhost|127\.0\.0\.1/i.test(c), false, `Localhost URL leaked in ${rel}`);
    assert.equal(/RESEND_API_KEY|IP_HASH_SALT|service_role|sb_secret_/i.test(c), false, `Secret identifier leaked in ${rel}`);
  }
});

test('PROFILE PHOTO: optimised assets/images/profile.webp is integrated cleanly in ID card and About section', () => {
  const webpPath = path.join(rootDir, 'assets/images/profile.webp');
  const origPath = path.join(rootDir, 'assets/images/profile.jpg');
  assert.ok(fs.existsSync(webpPath), 'assets/images/profile.webp must exist');
  assert.ok(fs.existsSync(origPath), 'original assets/images/profile.jpg must remain untouched');
  const webpSize = fs.statSync(webpPath).size;
  assert.ok(webpSize > 50_000 && webpSize <= 310_000, `profile.webp size (${webpSize}) should be optimised (~150-300 KB)`);

  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');

  const matches = html.match(/src="assets\/images\/profile\.webp"/g) || [];
  assert.equal(matches.length, 2, 'profile.webp should be integrated in both ID card and About section');
  assert.equal(html.includes('profile.jpg'), false, 'index.html should reference profile.webp, not unoptimised profile.jpg');
  assert.equal(html.includes('PHOTO PLACEHOLDER'), false, 'ID card photo placeholder must be replaced');
  assert.equal(html.includes('EDITORIAL PORTRAIT PLACEHOLDER'), false, 'About portrait placeholder must be replaced');
  assert.ok(html.includes('loading="eager"') && html.includes('loading="lazy"'), 'Hero photo should load eagerly and About photo lazily');
  assert.ok(css.includes('object-fit: cover') && css.includes('object-position: 50% 20%'), 'Portrait must use object-fit cover and proper object-position');
  assert.ok(css.includes('aspect-ratio: 4 / 3'), 'About portrait container must define aspect-ratio to prevent CLS');
});

test('CV INTEGRATION: PDF asset exists, real download links are wired in Hero, About, and Contact, and placeholder toast is removed', () => {
  const cvPath = path.join(rootDir, 'assets/documents/Niladri_Choudhury_CV.pdf');
  assert.ok(fs.existsSync(cvPath), 'assets/documents/Niladri_Choudhury_CV.pdf must exist');
  const header = fs.readFileSync(cvPath).subarray(0, 5).toString('ascii');
  assert.equal(header, '%PDF-', 'CV file must be a valid PDF');

  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(rootDir, 'script.js'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');

  const downloadLinks = html.match(/href="assets\/documents\/Niladri_Choudhury_CV\.pdf"\s+download="Niladri_Choudhury_CV\.pdf"/g) || [];
  assert.equal(downloadLinks.length, 3, 'Hero, About, and Contact should each have a real downloadable CV link');
  assert.ok(html.includes('id="cv-about"') && html.includes('Preview PDF'), 'About section must include CV download and PDF preview');
  assert.equal(script.includes('CV is a placeholder'), false, 'Old CV placeholder toast must be removed');
  assert.ok(css.includes('.cv-btn') && css.includes('.cv-row'), 'CV button and row styles must exist');
});

test('RECOGNITIONS: IBM SkillsBuild removed; Code Kolkata and TPU Learning Club 2026 added accurately', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const achMatch = html.match(/<section id="ach"[\s\S]*?<\/section>/);
  assert.ok(achMatch, 'Achievements section (#ach) must exist');
  const ach = achMatch[0];

  assert.equal(ach.includes('IBM SkillsBuild'), false, 'IBM SkillsBuild must be removed from #ach');
  assert.ok(ach.includes('JIS IdeaJam 2026'), 'JIS IdeaJam 2026 must remain');
  assert.ok(ach.includes('Innovocon HackNex Season 2'), 'Innovocon HackNex Season 2 must remain');
  assert.ok(ach.includes('Top 10 Finish — Code Kolkata') && ach.includes('COMPETITION / ACHIEVEMENT') && ach.includes('Secured a Top 10 finish in Code Kolkata.'), 'Code Kolkata Top 10 Finish entry missing or inaccurate');
  assert.ok(ach.includes('TPU Learning Club 2026 — Kolkata') && ach.includes('EVENT / PARTICIPATION') && ach.includes('Participated in TPU Learning Club 2026, Kolkata, held at the Indian School of Ethical Hacking (ISOEH).'), 'TPU Learning Club 2026 entry missing or inaccurate');
});

test('ADMIN PASSWORD RESET: validation, anti-enumeration, cooldown, recovery session enforcement, and Vercel rewrite', async () => {
  // 1. Redirect URL helper (production vs non-production origin)
  assert.equal(
    getPasswordResetRedirectUrl({ origin: COLLABORATOR_CONFIG.productionOrigin }),
    `${COLLABORATOR_CONFIG.productionOrigin}/admin/reset-password`
  );
  assert.equal(
    getPasswordResetRedirectUrl({ origin: 'https://preview.example.dev' }),
    'https://preview.example.dev/reset-password.html'
  );

  // 2. Email & password validation
  assert.equal(validateResetEmail('not-an-email').valid, false);
  assert.equal(validateResetEmail('  Admin@Niladri.Dev ').email, 'admin@niladri.dev');

  assert.equal(evaluatePasswordStrength('short').label, 'Weak');
  assert.equal(evaluatePasswordStrength('StrongPass!99').label, 'Strong');

  assert.equal(validateNewPassword('short', 'short').valid, false);
  assert.equal(validateNewPassword('alllowercase123', 'alllowercase123').valid, false);
  assert.equal(validateNewPassword('StrongPass!99', 'Different!99').valid, false);
  assert.equal(validateNewPassword('StrongPass!99', 'StrongPass!99').valid, true);

  // 3. Forgot password request: anti-enumeration message + 60s cooldown + rate-limit handling
  resetPasswordCooldownForTests();
  let resetCall = null;
  setSupabaseClientForTests({
    auth: {
      resetPasswordForEmail: async (email, opts) => {
        resetCall = { email, opts };
        return { data: {}, error: null };
      },
    },
  });

  const t0 = 1_700_000_000_000;
  const res = await requestPasswordReset('admin@niladri.dev', {
    redirectTo: `${COLLABORATOR_CONFIG.productionOrigin}/admin/reset-password`,
    now: () => t0,
  });
  assert.equal(res.ok, true);
  assert.match(res.message, /if an eligible account exists/i);
  assert.equal(resetCall.email, 'admin@niladri.dev');
  assert.equal(resetCall.opts.redirectTo, `${COLLABORATOR_CONFIG.productionOrigin}/admin/reset-password`);

  // Immediate duplicate submit blocked by cooldown
  await assert.rejects(
    () => requestPasswordReset('admin@niladri.dev', { now: () => t0 + 10_000 }),
    /please wait \d+s/i
  );

  // Rate limit error surfaced cleanly after cooldown
  setSupabaseClientForTests({
    auth: {
      resetPasswordForEmail: async () => ({ data: null, error: { status: 429, message: 'Email rate limit exceeded' } }),
    },
  });
  await assert.rejects(
    () => requestPasswordReset('admin@niladri.dev', { now: () => t0 + 65_000 }),
    /too many reset requests/i
  );

  // 4. Recovery password update: rejects without active recovery session, updates + signs out when valid
  setSupabaseClientForTests({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      updateUser: async () => { throw new Error('Should not call updateUser without recovery session'); },
    },
  });
  await assert.rejects(
    () => updateRecoveredPassword('StrongPass!99', 'StrongPass!99'),
    /missing or expired/i
  );

  let updatedPayload = null;
  let signedOutAfterUpdate = false;
  let touchedTables = [];
  setSupabaseClientForTests({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'recovery-jwt' } }, error: null }),
      updateUser: async payload => {
        updatedPayload = payload;
        return { data: { user: { id: 'admin-1' } }, error: null };
      },
      signOut: async () => {
        signedOutAfterUpdate = true;
        return { error: null };
      },
    },
    from: table => {
      touchedTables.push(table);
      throw new Error(`Password reset must never modify table ${table}`);
    },
  });

  const upd = await updateRecoveredPassword('StrongPass!99', 'StrongPass!99');
  assert.equal(upd.ok, true);
  assert.equal(updatedPayload.password, 'StrongPass!99');
  assert.equal(signedOutAfterUpdate, true);
  assert.deepEqual(touchedTables, []);
  setSupabaseClientForTests(null);

  // 5. Routing, headers, and UI wiring checks
  const vercel = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  const hasResetRewrite = vercel.rewrites.some(
    r => r.source === '/admin/reset-password' && r.destination === '/reset-password.html'
  );
  assert.ok(hasResetRewrite, 'vercel.json must rewrite /admin/reset-password to /reset-password.html');

  const adminJs = fs.readFileSync(path.join(rootDir, 'admin.js'), 'utf8');
  const resetHtml = fs.readFileSync(path.join(rootDir, 'reset-password.html'), 'utf8');
  const resetJs = fs.readFileSync(path.join(rootDir, 'reset-password.js'), 'utf8');

  assert.ok(adminJs.includes('Forgot Password?') && adminJs.includes('requestPasswordReset'), 'admin.js must include Forgot Password flow');
  assert.ok(resetHtml.includes('href="/styles.css"') && resetHtml.includes('src="/reset-password.js"'), 'reset-password.html must use root-absolute asset paths');
  assert.ok(resetHtml.includes('name="referrer" content="no-referrer"'), 'reset-password.html must set no-referrer meta');
  assert.ok(resetJs.includes('PASSWORD_RECOVERY') && resetJs.includes('exchangeCodeForSession'), 'reset-password.js must handle Supabase recovery events and PKCE code exchange');
  assert.ok(resetJs.includes('getSupabaseClient') && !resetJs.includes('createClient'), 'reset-password.js must reuse singleton Supabase client');
});

test('MANUAL EMAIL VERIFICATION: admin-only server-side verification, auth guards, audit log, and non-auto-approval', async () => {
  const validSubId = 'f1262daf-e2d1-4db9-8035-9d9490b9b2d8';

  // 1. Reject invalid submission ID before network call
  let called = false;
  await assert.rejects(
    () => manuallyVerifySubmissionEmail('not-a-uuid', async () => { called = true; }),
    /invalid submission id/i
  );
  assert.equal(called, false);

  // 2. Reject unauthenticated callers
  setSupabaseClientForTests({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  });
  await assert.rejects(
    () => manuallyVerifySubmissionEmail(validSubId, async () => { throw new Error('Should not fetch'); }),
    /unauthorized/i
  );

  // 3. Reject authenticated non-admin users (missing from public.admin_users)
  setSupabaseClientForTests({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'user-jwt', user: { id: 'u2' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: 'u2' } }, error: null }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  });
  await assert.rejects(
    () => manuallyVerifySubmissionEmail(validSubId, async () => { throw new Error('Should not fetch'); }),
    /unauthorized/i
  );

  // 4. Authenticated admin can manually verify a pending submission (without auto-approving)
  setSupabaseClientForTests({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'admin-jwt-token', user: { id: 'admin-1', email: 'admin@niladri.dev' } } }, error: null }),
      getUser: async () => ({ data: { user: { id: 'admin-1', email: 'admin@niladri.dev' } }, error: null }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: 'admin' }, error: null }) }) }) }),
  });

  let verifyReq = null;
  const res = await manuallyVerifySubmissionEmail(validSubId, async (url, opts) => {
    verifyReq = { url, opts };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        status: 'PENDING',
        email_verified: true,
        verification_method: 'admin_manual',
      }),
    };
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 'PENDING');
  assert.equal(res.email_verified, true);
  assert.equal(verifyReq.url, `${COLLABORATOR_CONFIG.supabaseFunctionsUrl}/admin-moderate`);
  assert.equal(verifyReq.opts.headers.Authorization, 'Bearer admin-jwt-token');
  assert.equal(verifyReq.opts.headers.apikey, COLLABORATOR_CONFIG.supabasePublishableKey);
  assert.deepEqual(JSON.parse(verifyReq.opts.body), {
    submission_id: validSubId,
    action: 'MANUAL_VERIFY_EMAIL',
    reason: '',
  });

  // 5. Already-verified (409), missing submission (404), and gateway { message } errors surface cleanly
  await assert.rejects(
    () => manuallyVerifySubmissionEmail(validSubId, async () => ({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Submission email is already verified.' }),
    })),
    /already verified/i
  );
  await assert.rejects(
    () => manuallyVerifySubmissionEmail(validSubId, async () => ({
      ok: false,
      status: 404,
      json: async () => ({ error: 'Submission not found.' }),
    })),
    /not found/i
  );
  await assert.rejects(
    () => manuallyVerifySubmissionEmail(validSubId, async () => ({
      ok: false,
      status: 401,
      json: async () => ({ code: 'UNAUTHORIZED_INVALID_JWT_FORMAT', message: 'Invalid JWT' }),
    })),
    /invalid jwt/i
  );
  setSupabaseClientForTests(null);

  // 6. Server Edge Function, atomic SQL RPC migration, & UI security contract checks
  const modFn = fs.readFileSync(path.join(rootDir, 'supabase/functions/admin-moderate/index.ts'), 'utf8');
  const rpcSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/20261208000001_manual_verify_submission_email_rpc.sql'),
    'utf8'
  );
  const adminJs = fs.readFileSync(path.join(rootDir, 'admin.js'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(rootDir, 'admin.html'), 'utf8');

  assert.ok(modFn.includes("'MANUAL_VERIFY_EMAIL'"), 'admin-moderate must support MANUAL_VERIFY_EMAIL');
  assert.ok(modFn.includes("sub.status !== 'PENDING'"), 'MANUAL_VERIFY_EMAIL must only allow PENDING submissions');
  assert.ok(modFn.includes("'manual_verify_submission_email'"), 'MANUAL_VERIFY_EMAIL must invoke atomic RPC');
  assert.ok(modFn.includes('p_submission_id: sub.id') && modFn.includes('p_admin_id: user.id'), 'RPC must receive verified submission id and server-verified user.id');
  assert.equal(/req\.json\(\)[\s\S]*admin_id/.test(modFn.slice(0, modFn.indexOf('manual_verify_submission_email'))), false, 'admin-moderate must never accept admin_id from request body');
  assert.ok(modFn.includes("action === 'APPROVE' && !sub.email_verified"), 'Normal APPROVE must still require verified email');

  assert.ok(rpcSql.includes('create or replace function public.manual_verify_submission_email'), 'RPC migration must define public.manual_verify_submission_email');
  assert.ok(
    rpcSql.includes('security definer') && /set\s+search_path\s*=\s*''/i.test(rpcSql),
    'RPC must use SECURITY DEFINER with an empty fixed search_path'
  );
  assert.ok(rpcSql.includes('for update'), 'RPC must lock submission row with SELECT ... FOR UPDATE');
  assert.ok(rpcSql.includes('from public.admin_users'), 'RPC must verify admin_id against public.admin_users');
  assert.ok(rpcSql.includes("v_sub.status <> 'PENDING'") && rpcSql.includes('v_sub.email_verified'), 'RPC must require PENDING and unverified state');
  assert.ok(rpcSql.includes('verification_token_hash = null') && rpcSql.includes('verification_expires_at = null'), 'RPC must clear verification token hash and expiry');
  assert.ok(rpcSql.includes('insert into public.moderation_logs') && rpcSql.includes("'admin_manual'"), 'RPC must atomically record MANUAL_VERIFY_EMAIL audit log');
  assert.ok(rpcSql.includes('revoke all on function public.manual_verify_submission_email(uuid, uuid) from public, anon, authenticated'), 'RPC must revoke execute from public, anon, authenticated');
  assert.ok(rpcSql.includes('grant execute on function public.manual_verify_submission_email(uuid, uuid) to service_role'), 'RPC must grant execute only to service_role');

  assert.ok(adminJs.includes('Manually Verify Email') && adminJs.includes('manuallyVerifySubmissionEmail'), 'admin.js must wire Manually Verify Email button');
  assert.ok(adminJs.includes("s.status === 'PENDING' && !s.email_verified"), 'Manually Verify Email button must only show for unverified pending submissions');
  assert.ok(adminHtml.includes('.btn:disabled'), 'admin.html must style disabled moderation buttons clearly');
});
