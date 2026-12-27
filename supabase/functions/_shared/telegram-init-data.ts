/**
 * Проверка подлинности Telegram Web App initData.
 *
 * Принимать нужно исходную строку Telegram.WebApp.initData,
 * а не объект initDataUnsafe.
 *
 * Алгоритм:
 * 1. Разобрать query string и отклонить повторяющиеся параметры.
 * 2. Исключить hash, отсортировать остальные пары по ключу.
 * 3. Сформировать data-check-string через перевод строки.
 * 4. Вычислить secret key: HMAC_SHA256("WebAppData", bot token).
 * 5. Вычислить HMAC_SHA256(data-check-string, secret key).
 * 6. Сравнить hex-подпись с hash из initData.
 */

import { requireEnv } from "./config.ts";

const MAX_AUTH_AGE_SECONDS = 10 * 60;
const MAX_FUTURE_SKEW_SECONDS = 30;

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

export interface VerifiedTelegramInitData {
  user: TelegramWebAppUser;
  authDate: number;
  queryId?: string;
  chatType?: string;
  chatInstance?: string;
  startParam?: string;
}

export class TelegramInitDataError extends Error {
  constructor(
    public readonly code:
      | "INVALID_INIT_DATA"
      | "INVALID_SIGNATURE"
      | "INIT_DATA_EXPIRED"
      | "INVALID_AUTH_DATE"
      | "INVALID_USER",
    message: string,
  ) {
    super(message);
    this.name = "TelegramInitDataError";
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new TelegramInitDataError(
      "INVALID_INIT_DATA",
      "Некорректный формат подписи Telegram.",
    );
  }

  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;

  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a[i] ^ b[i];
  }
  return difference === 0;
}

async function hmacSha256(
  keyBytes: Uint8Array,
  message: string,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );

  return new Uint8Array(signature);
}

function parseUser(value: string | undefined): TelegramWebAppUser {
  if (!value) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "В данных Telegram отсутствует пользователь.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Данные пользователя Telegram имеют неверный формат.",
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("id" in parsed) ||
    !("first_name" in parsed)
  ) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Данные пользователя Telegram неполные.",
    );
  }

  const candidate = parsed as Record<string, unknown>;

  if (
    typeof candidate.id !== "number" ||
    !Number.isSafeInteger(candidate.id) ||
    candidate.id <= 0 ||
    typeof candidate.first_name !== "string" ||
    candidate.first_name.trim().length === 0
  ) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Данные пользователя Telegram некорректны.",
    );
  }

  if (
    candidate.last_name !== undefined &&
    typeof candidate.last_name !== "string"
  ) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Некорректное поле last_name.",
    );
  }

  if (
    candidate.username !== undefined &&
    typeof candidate.username !== "string"
  ) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Некорректное поле username.",
    );
  }

  if (
    candidate.language_code !== undefined &&
    typeof candidate.language_code !== "string"
  ) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Некорректное поле language_code.",
    );
  }

  if (
    candidate.is_premium !== undefined &&
    typeof candidate.is_premium !== "boolean"
  ) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Некорректное поле is_premium.",
    );
  }

  if (
    candidate.photo_url !== undefined &&
    typeof candidate.photo_url !== "string"
  ) {
    throw new TelegramInitDataError(
      "INVALID_USER",
      "Некорректное поле photo_url.",
    );
  }

  return {
    id: candidate.id,
    first_name: candidate.first_name,
    ...(typeof candidate.last_name === "string"
      ? { last_name: candidate.last_name }
      : {}),
    ...(typeof candidate.username === "string"
      ? { username: candidate.username }
      : {}),
    ...(typeof candidate.language_code === "string"
      ? { language_code: candidate.language_code }
      : {}),
    ...(typeof candidate.is_premium === "boolean"
      ? { is_premium: candidate.is_premium }
      : {}),
    ...(typeof candidate.photo_url === "string"
      ? { photo_url: candidate.photo_url }
      : {}),
  };
}

/**
 * Проверяет исходную строку initData и возвращает доверенные данные.
 *
 * @param initData Исходная строка Telegram.WebApp.initData.
 * @param nowSeconds Текущее Unix-время в секундах; параметр можно
 * передать явно для детерминированных тестов.
 */
export async function verifyTelegramInitData(
  initData: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<VerifiedTelegramInitData> {
  if (
    typeof initData !== "string" ||
    initData.length === 0 ||
    initData.length > 16_384
  ) {
    throw new TelegramInitDataError(
      "INVALID_INIT_DATA",
      "Отсутствуют данные Telegram или превышен допустимый размер.",
    );
  }

  const params = new URLSearchParams(initData);
  const values = new Map<string, string>();

  for (const [key, value] of params.entries()) {
    if (values.has(key)) {
      throw new TelegramInitDataError(
        "INVALID_INIT_DATA",
        "В данных Telegram обнаружены повторяющиеся параметры.",
      );
    }
    values.set(key, value);
  }

  const receivedHash = values.get("hash");
  if (!receivedHash) {
    throw new TelegramInitDataError(
      "INVALID_INIT_DATA",
      "В данных Telegram отсутствует подпись.",
    );
  }

  const hashBytes = hexToBytes(receivedHash);
  values.delete("hash");

  const dataCheckString = Array.from(values.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const botToken = requireEnv("TELEGRAM_BOT_TOKEN");
  const secretKey = await hmacSha256(
    new TextEncoder().encode("WebAppData"),
    botToken,
  );
  const calculatedHash = await hmacSha256(
    secretKey,
    dataCheckString,
  );

  if (!constantTimeEqual(calculatedHash, hashBytes)) {
    throw new TelegramInitDataError(
      "INVALID_SIGNATURE",
      "Подпись данных Telegram недействительна.",
    );
  }

  const authDateValue = values.get("auth_date");
  if (!authDateValue || !/^\d+$/.test(authDateValue)) {
    throw new TelegramInitDataError(
      "INVALID_AUTH_DATE",
      "Отсутствует или некорректна дата авторизации Telegram.",
    );
  }

  const authDate = Number(authDateValue);
  if (!Number.isSafeInteger(authDate) || authDate <= 0) {
    throw new TelegramInitDataError(
      "INVALID_AUTH_DATE",
      "Дата авторизации Telegram некорректна.",
    );
  }

  if (authDate > nowSeconds + MAX_FUTURE_SKEW_SECONDS) {
    throw new TelegramInitDataError(
      "INVALID_AUTH_DATE",
      "Дата авторизации Telegram находится в будущем.",
    );
  }

  if (nowSeconds - authDate > MAX_AUTH_AGE_SECONDS) {
    throw new TelegramInitDataError(
      "INIT_DATA_EXPIRED",
      "Срок действия данных авторизации Telegram истёк.",
    );
  }

  return {
    user: parseUser(values.get("user")),
    authDate,
    ...(values.has("query_id") ? { queryId: values.get("query_id") } : {}),
    ...(values.has("chat_type") ? { chatType: values.get("chat_type") } : {}),
    ...(values.has("chat_instance")
      ? { chatInstance: values.get("chat_instance") }
      : {}),
    ...(values.has("start_param")
      ? { startParam: values.get("start_param") }
      : {}),
  };
}
