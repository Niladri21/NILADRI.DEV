// Strict origin-allowlist CORS helper (no wildcard fallback)
export function resolveCorsHeaders(req: Request, methods: string, allowNoOriginOnGet = false) {
  const raw = Deno.env.get('ALLOWED_ORIGIN') || '';
  const allowed = raw.split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.get('Origin');

  if (!origin) {
    if (allowNoOriginOnGet && req.method === 'GET') {
      return { ok: true, headers: { 'Vary': 'Origin' } };
    }
    return { ok: false, headers: { 'Vary': 'Origin' } };
  }

  if (!allowed.length || !allowed.includes(origin)) {
    return { ok: false, headers: { 'Vary': 'Origin' } };
  }

  return {
    ok: true,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': methods,
      'Vary': 'Origin',
    },
  };
}
