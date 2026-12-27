/**
 * Общая проверка JWT для закрытых Supabase Edge Functions.
 *
 * Возвращает claims только после успешной проверки подписи и срока действия.
 * Не выполняет проверку доступа к конкретной комнате или ресурсу:
 * это обязанность обработчика соответствующей бизнес-операции.
 */

import { AppError } from "./errors.ts";
import { JwtError, verifyAccessToken } from "./jwt.ts";
import type { AccessTokenClaims } from "./jwt.ts";

/**
 * Проверяет Authorization: Bearer <token>.
 * При отсутствии или недействительности токена выбрасывает безопасную 401.
 */
export async function requireAuth(
  request: Request,
): Promise<AccessTokenClaims> {
  const authorization = request.headers.get("Authorization");
  const match = authorization?.match(/^Bearer ([^\s]+)$/i);

  if (!match) {
    throw new AppError(
      401,
      "UNAUTHORIZED",
      "Требуется действующая авторизация.",
    );
  }

  try {
    return await verifyAccessToken(match[1]);
  } catch (error) {
    if (error instanceof JwtError) {
      throw new AppError(
        401,
        "UNAUTHORIZED",
        "Требуется действующая авторизация.",
      );
    }

    // Ошибки конфигурации/инфраструктуры не маскируем под неверный токен.
    throw error;
  }
}
