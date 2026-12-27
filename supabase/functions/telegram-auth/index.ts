/**
 * Публичная точка входа авторизации Mini App.
 *
 * Доверять личности пользователя можно только после проверки исходного
 * Telegram initData. Идентификаторы из тела запроса не используются.
 */

import { verifyTelegramInitData, TelegramInitDataError } from "../_shared/telegram-init-data.ts";
import { createAccessToken } from "../_shared/jwt.ts";
import { getSupabaseAdmin } from "../_shared/supabase-admin.ts";
import { AppError, errorResponse } from "../_shared/errors.ts";
import { jsonResponse, optionsResponse } from "../_shared/http.ts";

const MAX_BODY_BYTES = 20 * 1024;

function badRequest(message = "Переданы некорректные данные запроса."): Response {
  return errorResponse(new AppError(400, "INVALID_REQUEST", message));
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return optionsResponse();
  }

  if (request.method !== "POST") {
    return errorResponse(
      new AppError(405, "METHOD_NOT_ALLOWED", "Метод не поддерживается."),
    );
  }

  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return badRequest("Ожидается Content-Type: application/json.");
    }

    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return badRequest("Размер запроса превышает допустимый предел.");
    }

    const rawBody = await request.text();
    if (
      new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES
    ) {
      return badRequest("Размер запроса превышает допустимый предел.");
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return badRequest("Тело запроса должно содержать корректный JSON.");
    }

    if (
      typeof body !== "object" ||
      body === null ||
      !("initData" in body) ||
      typeof (body as { initData?: unknown }).initData !== "string"
    ) {
      return badRequest("В запросе отсутствует строковое поле initData.");
    }

    const initData = (body as { initData: string }).initData;

    let verified;
    try {
      verified = await verifyTelegramInitData(initData);
    } catch (error) {
      if (error instanceof TelegramInitDataError) {
        return errorResponse(
          new AppError(
            401,
            "TELEGRAM_AUTH_FAILED",
            "Не удалось подтвердить авторизацию через Telegram. Откройте приложение заново.",
          ),
        );
      }
      throw error;
    }

    const telegramUser = verified.user;
    const supabase = getSupabaseAdmin();

    // Upsert по уникальному telegram_id безопасен при одновременных
    // первых входах с одного Telegram-аккаунта.
    const { data: user, error: upsertError } = await supabase
      .from("users")
      .upsert(
        {
          telegram_id: telegramUser.id,
          first_name: telegramUser.first_name,
          last_name: telegramUser.last_name ?? null,
          username: telegramUser.username ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "telegram_id" },
      )
      .select("id, telegram_id, first_name, last_name, username")
      .single();

    if (upsertError || !user) {
      // Не записываем в лог initData, данные профиля или credentials.
      console.error("telegram-auth: user upsert failed", {
        code: upsertError?.code ?? "NO_USER_RETURNED",
      });
      throw new AppError(
        500,
        "AUTH_PERSISTENCE_FAILED",
        "Не удалось завершить авторизацию. Попробуйте позже.",
      );
    }

    const token = await createAccessToken(user.id, telegramUser.id);

    return jsonResponse({
      access_token: token.accessToken,
      token_type: "Bearer",
      expires_in: token.expiresIn,
      user: {
        id: user.id,
        telegram_id: user.telegram_id,
        first_name: user.first_name,
        last_name: user.last_name,
        username: user.username,
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error);
    }

    // Не логируем объект ошибки: сторонние библиотеки могут включать
    // в него детали запроса. Подробная диагностика добавляется отдельно.
    console.error("telegram-auth: unexpected server error");
    return errorResponse(
      new AppError(
        500,
        "INTERNAL_SERVER_ERROR",
        "Внутренняя ошибка сервера.",
      ),
    );
  }
});
