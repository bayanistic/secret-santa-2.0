/**
 * Публичная точка входа авторизации Mini App.
 *
 * Доверять личности пользователя можно только после проверки исходного
 * Telegram initData. Идентификаторы из тела запроса не используются.
 */

import {
  verifyTelegramInitData,
  TelegramInitDataError,
} from "../_shared/telegram-init-data.ts";
import { createAccessToken, verifyAccessToken } from "../_shared/jwt.ts";
import { getSupabaseAdmin } from "../_shared/supabase-admin.ts";
import { enforceAuthRateLimit } from "../_shared/rate-limit.ts";
import { AppError, errorResponse } from "../_shared/errors.ts";
import { jsonResponse, optionsResponse } from "../_shared/http.ts";

const MAX_BODY_BYTES = 20 * 1024;

function badRequest(
  request: Request,
  message = "Переданы некорректные данные запроса.",
): Response {
  return errorResponse(new AppError(400, "INVALID_REQUEST", message), request);
}

async function readBodyLimited(
  request: Request,
  maxBytes: number,
): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new AppError(
        413,
        "PAYLOAD_TOO_LARGE",
        "Размер запроса превышает допустимый предел.",
      );
    }

    chunks.push(value);
  }

  const bodyBytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bodyBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bodyBytes);
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return optionsResponse(request);
  }

  if (request.method !== "POST") {
    return errorResponse(
      new AppError(405, "METHOD_NOT_ALLOWED", "Метод не поддерживается."),
      request,
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    await enforceAuthRateLimit(request, supabase);

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return badRequest(request, "Ожидается Content-Type: application/json.");
    }

    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      throw new AppError(
        413,
        "PAYLOAD_TOO_LARGE",
        "Размер запроса превышает допустимый предел.",
      );
    }

    const rawBody = await readBodyLimited(request, MAX_BODY_BYTES);

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return badRequest(request, "Тело запроса должно содержать корректный JSON.");
    }

    if (
      typeof body !== "object" ||
      body === null ||
      !("initData" in body) ||
      typeof (body as { initData?: unknown }).initData !== "string"
    ) {
      return badRequest(request, "В запросе отсутствует строковое поле initData.");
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
          request,
        );
      }
      throw error;
    }

    const telegramUser = verified.user;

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

    // Проверяем соответствие пары ключей до отправки токена клиенту.
    await verifyAccessToken(token.accessToken);

    return jsonResponse(
      {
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
      },
      200,
      {},
      request,
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error, request);
    }

    console.error("telegram-auth: unexpected server error");
    return errorResponse(
      new AppError(
        500,
        "INTERNAL_SERVER_ERROR",
        "Внутренняя ошибка сервера.",
      ),
      request,
    );
  }
});
