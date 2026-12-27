/**
 * Выпуск и проверка JWT приложения.
 *
 * Алгоритм жёстко ограничен RS256. Закрытый ключ используется только
 * при выпуске токена; для проверки загружается исключительно открытый ключ.
 */

import { requireEnv } from "./config.ts";

const JWT_ISSUER = "secret-santa-api";
const JWT_AUDIENCE = "secret-santa";
const JWT_ALGORITHM = "RS256";
const JWT_LIFETIME_SECONDS = 24 * 60 * 60;
const CLOCK_SKEW_SECONDS = 30;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface AccessTokenClaims {
  iss: typeof JWT_ISSUER;
  aud: typeof JWT_AUDIENCE;
  sub: string;
  iat: number;
  exp: number;
  jti: string;
  telegram_id: number;
}

export interface CreatedAccessToken {
  accessToken: string;
  expiresIn: number;
}

export class JwtError extends Error {
  constructor(message = "Invalid or expired access token") {
    super(message);
    this.name = "JwtError";
  }
}

let privateKeyPromise: Promise<CryptoKey> | undefined;
let publicKeyPromise: Promise<CryptoKey> | undefined;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/\s+/g, "");
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new JwtError();
  }

  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return decodeBase64(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function encodeJson(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function decodeJson<T>(value: string): T {
  try {
    const bytes = decodeBase64Url(value);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    throw new JwtError();
  }
}

/** Секреты хранятся как Base64 от PEM, а не как открытый текст PEM. */
function pemToDer(base64Pem: string, label: string): Uint8Array {
  let pem: string;

  try {
    pem = new TextDecoder().decode(decodeBase64(base64Pem));
  } catch {
    throw new Error(`JWT key secret is not valid Base64: ${label}`);
  }

  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = pem.match(
    new RegExp(
      `-----BEGIN ${escapedLabel}-----([\\s\\S]*?)-----END ${escapedLabel}-----`,
    ),
  );

  if (!match) {
    throw new Error(`JWT key has an invalid PEM format: ${label}`);
  }

  try {
    return decodeBase64(match[1]);
  } catch {
    throw new Error(`JWT key contains invalid PEM data: ${label}`);
  }
}

function getPrivateKey(): Promise<CryptoKey> {
  privateKeyPromise ??= (async () => {
    const der = pemToDer(
      requireEnv("JWT_PRIVATE_KEY_B64"),
      "PRIVATE KEY",
    );

    return await crypto.subtle.importKey(
      "pkcs8",
      toArrayBuffer(der),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
  })();

  return privateKeyPromise;
}

function getPublicKey(): Promise<CryptoKey> {
  publicKeyPromise ??= (async () => {
    const der = pemToDer(
      requireEnv("JWT_PUBLIC_KEY_B64"),
      "PUBLIC KEY",
    );

    return await crypto.subtle.importKey(
      "spki",
      toArrayBuffer(der),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
  })();

  return publicKeyPromise;
}

/**
 * Выпускает JWT на 24 часа.
 * Вызывать только после серверной проверки Telegram initData и получения
 * доверенных users.id и users.telegram_id из базы данных.
 */
export async function createAccessToken(
  userId: string,
  telegramId: number,
): Promise<CreatedAccessToken> {
  if (!UUID_PATTERN.test(userId) || !Number.isSafeInteger(telegramId) ||
    telegramId <= 0) {
    throw new Error("Cannot issue JWT for an invalid user identity");
  }

  const now = Math.floor(Date.now() / 1000);
  const claims: AccessTokenClaims = {
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    sub: userId,
    iat: now,
    exp: now + JWT_LIFETIME_SECONDS,
    jti: crypto.randomUUID(),
    telegram_id: telegramId,
  };

  const header = encodeJson({ alg: JWT_ALGORITHM, typ: "JWT" });
  const payload = encodeJson(claims);
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    await getPrivateKey(),
    new TextEncoder().encode(signingInput),
  );

  return {
    accessToken: `${signingInput}.${encodeBase64Url(new Uint8Array(signature))}`,
    expiresIn: JWT_LIFETIME_SECONDS,
  };
}

/**
 * Проверяет подпись и обязательные claims. Не принимает алгоритм из токена
 * как настройку: разрешён только RS256.
 */
export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  if (typeof token !== "string" || token.length === 0 || token.length > 8192) {
    throw new JwtError();
  }

  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new JwtError();
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeJson<{ alg?: unknown; typ?: unknown }>(encodedHeader);

  if (header.alg !== JWT_ALGORITHM || header.typ !== "JWT") {
    throw new JwtError();
  }

  const signature = decodeBase64Url(encodedSignature);
  let signatureIsValid = false;

  try {
    signatureIsValid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      await getPublicKey(),
      toArrayBuffer(signature),
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`),
    );
  } catch {
    throw new JwtError();
  }

  if (!signatureIsValid) {
    throw new JwtError();
  }

  const claims = decodeJson<Partial<AccessTokenClaims>>(encodedPayload);
  const now = Math.floor(Date.now() / 1000);

  if (
    claims.iss !== JWT_ISSUER ||
    claims.aud !== JWT_AUDIENCE ||
    typeof claims.sub !== "string" ||
    !UUID_PATTERN.test(claims.sub) ||
    !Number.isSafeInteger(claims.iat) ||
    !Number.isSafeInteger(claims.exp) ||
    typeof claims.jti !== "string" ||
    !UUID_PATTERN.test(claims.jti) ||
    !Number.isSafeInteger(claims.telegram_id) ||
    (claims.telegram_id ?? 0) <= 0 ||
    (claims.iat ?? Number.POSITIVE_INFINITY) > now + CLOCK_SKEW_SECONDS ||
    (claims.exp ?? 0) <= now ||
    (claims.exp ?? 0) <= (claims.iat ?? 0) ||
    (claims.exp ?? 0) - (claims.iat ?? 0) > JWT_LIFETIME_SECONDS
  ) {
    throw new JwtError();
  }

  return claims as AccessTokenClaims;
}
