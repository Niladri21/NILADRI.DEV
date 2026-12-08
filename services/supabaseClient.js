// Shared Supabase client wrapper (publishable key only, zero privileged secrets)
import { COLLABORATOR_CONFIG } from '../data/collaboratorConfig.js';

let cachedClient = null;
let clientPromise = null;

export function isSupabaseConfigured() {
  return Boolean(COLLABORATOR_CONFIG.supabaseUrl && COLLABORATOR_CONFIG.supabasePublishableKey);
}

export async function getSupabaseClient(loader = () => import('https://esm.sh/@supabase/supabase-js@2')) {
  if (cachedClient) return cachedClient;
  if (clientPromise) return clientPromise;
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase configuration is missing.');
  }

  clientPromise = (async () => {
    const { createClient } = await loader();
    cachedClient = createClient(
      COLLABORATOR_CONFIG.supabaseUrl,
      COLLABORATOR_CONFIG.supabasePublishableKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      }
    );
    return cachedClient;
  })().catch(err => {
    clientPromise = null;
    throw err;
  });

  return clientPromise;
}

export function setSupabaseClientForTests(client) {
  cachedClient = client;
  clientPromise = client ? Promise.resolve(client) : null;
}
