/**
 * Единый формат ошибок API.
 * Внешним клиентам не передаются stack trace и внутренние детали.
 */

import { jsonResponse } from "./http.ts";

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function errorResponse(
  error: unknown,
  request?: Request,
): Response {
  if (error instanceof AppError) {
    return jsonResponse(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      error.status,
      {},
      request,
    );
  }

  // Подробности неизвестной ошибки оставляем только в серверных логах.
  console.error("Unhandled Edge Function error", error);

  return jsonResponse(
    {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "Внутренняя ошибка сервера.",
      },
    },
    500,
    {},
    request,
  );
}
