// NILADRI.DEV — Collaborator Platform Configuration
// Stores ONLY the public Supabase project URL and publishable key.
// NEVER place secret or privileged server-side keys in frontend code.

const DEFAULT_PRODUCTION_ORIGIN = 'https://niladri-dev-gamma.vercel.app';
const DEFAULT_SUPABASE_REST_URL = 'https://pbaraynromghuhjwgeca.supabase.co/rest/v1/';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable__V6lknXFvjlrH6UEm9N3KQ_pIwM7J-j';

export function normalizeSupabaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

const runtimeOverride = (typeof window !== 'undefined' && window.__NILADRI_SUPABASE__) || null;
const baseUrl = normalizeSupabaseUrl(runtimeOverride?.url ?? DEFAULT_SUPABASE_REST_URL);
const publishableKey = String(
  runtimeOverride?.publishableKey ?? runtimeOverride?.anonKey ?? DEFAULT_SUPABASE_PUBLISHABLE_KEY
).trim();

export const COLLABORATOR_CONFIG = {
  productionOrigin: DEFAULT_PRODUCTION_ORIGIN,
  supabaseUrl: baseUrl,
  supabaseRestUrl: baseUrl ? `${baseUrl}/rest/v1/` : '',
  supabaseFunctionsUrl: baseUrl ? `${baseUrl}/functions/v1` : '',
  supabasePublishableKey: publishableKey,
  // Alias kept for SDK/header helpers; holds the publishable key only
  supabaseAnonKey: publishableKey,
  maxAvatarBytes: 2 * 1024 * 1024,
  allowedAvatarTypes: ['image/jpeg', 'image/png', 'image/webp'],
  testimonialMinLength: 20,
  testimonialMaxLength: 1200,
};
