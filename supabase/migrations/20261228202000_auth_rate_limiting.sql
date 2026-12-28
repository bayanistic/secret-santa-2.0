-- Distributed rate limiting for the public Telegram authentication endpoint.
-- The Edge Function stores only a SHA-256 hash of the client address.

CREATE TABLE public.auth_rate_limits (
  key_hash text PRIMARY KEY
    CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_rate_limits_expires_at_idx
  ON public.auth_rate_limits (expires_at);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.auth_rate_limits FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.auth_rate_limits TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;

CREATE OR REPLACE FUNCTION public.consume_auth_rate_limit(
  p_key_hash text,
  p_window_start timestamptz,
  p_limit integer,
  p_ttl_seconds integer DEFAULT 86400
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  current_count integer;
BEGIN
  IF p_key_hash IS NULL
    OR p_key_hash !~ '^[0-9a-f]{64}$'
    OR p_window_start IS NULL
    OR p_limit < 1
    OR p_ttl_seconds < 60
  THEN
    RAISE EXCEPTION 'Invalid rate limit parameters';
  END IF;

  INSERT INTO public.auth_rate_limits (
    key_hash,
    window_start,
    request_count,
    expires_at,
    updated_at
  )
  VALUES (
    p_key_hash,
    p_window_start,
    1,
    pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds),
    pg_catalog.now()
  )
  ON CONFLICT (key_hash) DO UPDATE
  SET
    window_start = CASE
      WHEN public.auth_rate_limits.window_start = EXCLUDED.window_start
        THEN public.auth_rate_limits.window_start
      ELSE EXCLUDED.window_start
    END,
    request_count = CASE
      WHEN public.auth_rate_limits.window_start = EXCLUDED.window_start
        THEN public.auth_rate_limits.request_count + 1
      ELSE 1
    END,
    expires_at = EXCLUDED.expires_at,
    updated_at = pg_catalog.now()
  RETURNING request_count INTO current_count;

  -- Opportunistic cleanup of expired IP-hash buckets.
  DELETE FROM public.auth_rate_limits
  WHERE expires_at < pg_catalog.now();

  RETURN current_count <= p_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_auth_rate_limit(text, timestamptz, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_auth_rate_limit(text, timestamptz, integer, integer)
  TO service_role;
