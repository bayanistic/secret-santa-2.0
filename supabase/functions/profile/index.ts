/**
 * Возвращает профиль текущего авторизованного пользователя.
 *
 * Идентификатор пользователя берётся только из проверенного JWT (claim sub).
 * Клиент не может указать user_id для чтения чужого профиля.
 */

import { requireAuth } from "../_shared/require-auth.ts";
import { getSupabaseAdmin } from "../_shared/supabase-admin.ts";
import { AppError, errorResponse } from "../_shared/errors.ts";
import { jsonResponse, optionsResponse } from "../_shared/http.ts";

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return optionsResponse();
  }

  if (request.method !== "GET") {
    return errorResponse(
      new AppError(
        405,
        "METHOD_NOT_ALLOWED",
        "Метод не поддерживается.",
      ),
    );
  }

  try {
    const claims = await requireAuth(request);
    const supabase = getSupabaseAdmin();

    const { data: user, error } = await supabase
      .from("users")
      .select(
        "id, telegram_id, first_name, last_name, username, created_at",
      )
      .eq("id", claims.sub)
      .maybeSingle();

    if (error) {
      // Не записываем в лог данные профиля или credentials.
      console.error("profile: database query failed", {
        code: error.code,
      });
      throw new AppError(
        500,
        "PROFILE_READ_FAILED",
        "Не удалось получить профиль. Попробуйте позже.",
      );
    }

    if (!user) {
      throw new AppError(
        404,
        "PROFILE_NOT_FOUND",
        "Профиль пользователя не найден.",
      );
    }

    return jsonResponse({
      user: {
        id: user.id,
        telegram_id: user.telegram_id,
        first_name: user.first_name,
        last_name: user.last_name,
        username: user.username,
        created_at: user.created_at,
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error);
    }

    // Не выводим объект ошибки: он может содержать внутренние детали.
    console.error("profile: unexpected server error");
    return errorResponse(
      new AppError(
        500,
        "INTERNAL_SERVER_ERROR",
        "Внутренняя ошибка сервера.",
      ),
    );
  }
});
