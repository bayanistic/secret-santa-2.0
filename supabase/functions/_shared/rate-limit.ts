/**
 * Распределённый rate limit публичной Telegram auth-функции.
 * Счётчик хранится в Postgres, поэтому не сбрасывается между Edge isolate.
 * В БД сохраняется SHA-256 IP, а не исходный IP-адрес.
 */

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { AppError } from "./errors.ts";

const WINDOW_SECONDS = 60;
const MAX_REQUESTS_PER_WINDOW = 30;
const RECORD_TTL_SECONDS = 24 * 60 * 60;

function getClientAddress(request: Request): string {
  const direct = request.headers.get("cf-connecting-ip")?.trim();
  if (direct) return direct;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  const firstForwarded = forwarded?.split(",")[0]?.trim();
  return firstForwarded || "unknown";
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

export async function enforceAuthRateLimit(
  request: Request,
  supabase: SupabaseClient,
): Promise<void> {
  const addressHash = await sha256Hex(getClientAddress(request));
  const nowSeconds = Math.floor(Date.now() / 1000);
  const windowStartSeconds =
    Math.floor(nowSeconds / WINDOW_SECONDS) * WINDOW_SECONDS;

  const { data, error } = await supabase.rpc("consume_auth_rate_limit", {
    p_key_hash: addressHash,
    p_window_start: new Date(windowStartSeconds * 1000).toISOString(),
    p_limit: MAX_REQUESTS_PER_WINDOW,
    p_ttl_seconds: RECORD_TTL_SECONDS,
  });

  if (error) {
    console.error("telegram-auth: rate limit check failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError(
      503,
      "AUTH_TEMPORARILY_UNAVAILABLE",
      "Авторизация временно недоступна. Попробуйте позже.",
    );
  }

  if (data === false) {
    throw new AppError(
      429,
      "RATE_LIMITED",
      "Слишком много попыток авторизации. Подождите минуту и попробуйте снова.",
    );
  }

  if (data !== true) {
    throw new AppError(
      503,
      "AUTH_TEMPORARILY_UNAVAILABLE",
      "Авторизация временно недоступна. Попробуйте позже.",
    );
  }
}
