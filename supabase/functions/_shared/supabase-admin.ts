/**
 * Серверный клиент Supabase для Edge Functions.
 *
 * Использует service_role, который обходит RLS. Поэтому этот клиент
 * нельзя использовать без предварительной серверной проверки прав
 * пользователя и допустимости конкретной операции.
 *
 * Никогда не импортируйте этот модуль в Mini App и не возвращайте
 * service-role key клиенту.
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireEnv } from "./config.ts";

let adminClient: SupabaseClient | undefined;

/**
 * Возвращает единственный серверный Supabase-клиент для текущего runtime.
 * Переменные окружения читаются лениво при первом вызове.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (adminClient) {
    return adminClient;
  }

  const supabaseUrl = requireEnv("SUPABASE_URL");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(supabaseUrl);
  } catch {
    throw new Error("SUPABASE_URL must be a valid absolute URL");
  }

  if (
    parsedUrl.protocol !== "https:" &&
    parsedUrl.hostname !== "localhost" &&
    parsedUrl.hostname !== "127.0.0.1"
  ) {
    throw new Error("SUPABASE_URL must use HTTPS");
  }

  adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  return adminClient;
}
