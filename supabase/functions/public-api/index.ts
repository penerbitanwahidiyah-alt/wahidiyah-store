// Edge Function: public-api (D-014, SEC-11) — gerbang opsional untuk aplikasi mobile publik.
// Menambahkan pembatasan laju per IP dan cache singkat di depan fungsi public_* (yang sudah aman tanpa gerbang).
// CATATAN: pembatas laju ini berada di memori per instance, jadi bersifat "upaya terbaik", bukan jaminan global.
// Untuk batas yang ketat gunakan layanan eksternal (mis. WAF/CDN rate limiting) di depan fungsi ini.
// Hanya memakai kunci ANON; tidak pernah service_role.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*'; // aplikasi native tidak mengirim Origin

const ALLOWED_FUNCTIONS = new Set([
  'public_overview',
  'public_sales_summary',
  'public_sales_chart',
  'public_best_sellers',
  'public_stock_status',
  'public_finance_summary',
  'public_info',
]);
const ALLOWED_PARAMS = new Set(['p_org_code', 'p_range']);

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const hits = new Map<string, number[]>();

function limited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  }
  return recent.length > MAX_PER_WINDOW;
}

const headers = (extra: Record<string, string> = {}) => ({
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Content-Type': 'application/json',
  ...extra,
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS')
    return new Response(null, {
      status: 204,
      headers: headers({ 'Access-Control-Allow-Headers': 'content-type' }),
    });
  if (req.method !== 'GET')
    return new Response(JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED' } }), {
      status: 405,
      headers: headers(),
    });

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (limited(ip)) {
    return new Response(JSON.stringify({ error: { code: 'RATE_LIMITED' } }), {
      status: 429,
      headers: headers({ 'Retry-After': '60' }),
    });
  }

  const url = new URL(req.url);
  const fn = url.searchParams.get('fn') ?? '';
  if (!ALLOWED_FUNCTIONS.has(fn)) {
    return new Response(JSON.stringify({ error: { code: 'VALIDATION_ERROR' } }), {
      status: 400,
      headers: headers(),
    });
  }
  const args: Record<string, string> = {};
  for (const [k, v] of url.searchParams) if (ALLOWED_PARAMS.has(k) && v.length <= 16) args[k] = v;

  const upstream = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const body = await upstream.text();
  if (!upstream.ok) {
    return new Response(
      JSON.stringify({
        error: { code: upstream.status === 400 ? 'VALIDATION_ERROR' : 'UPSTREAM_ERROR' },
      }),
      { status: upstream.status === 400 ? 400 : 502, headers: headers() },
    );
  }
  return new Response(body, {
    status: 200,
    headers: headers({ 'Cache-Control': 'public, max-age=30' }),
  });
});
