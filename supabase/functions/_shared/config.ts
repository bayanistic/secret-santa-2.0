/**
 * Общие функции чтения конфигурации Supabase Edge Functions.
 *
 * Секреты читаются только на сервере через Deno.env.
 * Не импортируйте этот модуль в клиентский Mini App.
 */

export function getEnv(name: string): string | undefined {
  const value = Deno.env.get(name)?.trim();
  return value ? value : undefined;
}

export function requireEnv(name: string): string {
  const value = getEnv(name);

  if (!value) {
    throw new Error(`Required environment variable is missing: ${name}`);
  }

  return value;
}
