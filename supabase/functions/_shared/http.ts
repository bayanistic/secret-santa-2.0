/**
 * Общие HTTP-заголовки и JSON-ответы для Supabase Edge Functions.
 *
 * CORS работает по точному allow-list MINI_APP_ALLOWED_ORIGINS
 * (список origin через запятую). При пустом списке браузерные origin
 * не разрешаются; wildcard намеренно не используется.
 */

const ALLOWED_HEADERS =
  "authorization, x-client-info, apikey, content-type";
const ALLOWED_METHODS = "GET, POST, PATCH, DELETE, OPTIONS";

function isAllowedOrigin(origin: string): boolean {
  const configured = Deno.env.get("MINI_APP_ALLOWED_ORIGINS") ?? "";
  return configured.split(",").some((item) => item.trim() === origin);
}

function corsHeaders(request: Request): Headers {
  const headers = new Headers();
  headers.set("Vary", "Origin");
  headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
  headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);

  const origin = request.headers.get("origin");
  if (origin && isAllowedOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }

  return headers;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: HeadersInit = {},
  request?: Request,
): Response {
  const headers = request ? corsHeaders(request) : new Headers();
  headers.set("Content-Type", "application/json; charset=utf-8");

  new Headers(extraHeaders).forEach((value, key) => {
    headers.set(key, value);
  });

  return new Response(JSON.stringify(body), { status, headers });
}

export function optionsResponse(request: Request): Response {
  const headers = corsHeaders(request);
  const origin = request.headers.get("origin");

  if (origin && !headers.has("Access-Control-Allow-Origin")) {
    return new Response(null, { status: 403, headers });
  }

  return new Response(null, { status: 204, headers });
}
