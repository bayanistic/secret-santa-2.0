/**
 * Rooms API for the Telegram Mini App.
 * All identity comes from the application's verified RS256 JWT.
 * The service-role client is used only after requireAuth().
 */

import { requireAuth } from "../_shared/require-auth.ts";
import { getSupabaseAdmin } from "../_shared/supabase-admin.ts";
import { AppError, errorResponse } from "../_shared/errors.ts";
import { jsonResponse, optionsResponse } from "../_shared/http.ts";

const MAX_BODY_BYTES = 4 * 1024;
const ROOM_SELECT =
  "room_id, display_name, role, status, joined_at, rooms!room_members_room_id_fkey!inner(id, name, join_code, status, owner_user_id, registration_open, exclusions_enabled, created_at, updated_at)";

async function readBodyLimited(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new AppError(413, "PAYLOAD_TOO_LARGE", "Размер запроса слишком большой.");
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function parseJoinBody(value: unknown): { joinCode: string; displayName: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError(400, "INVALID_REQUEST", "Переданы некорректные данные.");
  }

  const body = value as Record<string, unknown>;
  if (
    typeof body.join_code !== "string" ||
    typeof body.display_name !== "string" ||
    Object.keys(body).some((key) => key !== "join_code" && key !== "display_name")
  ) {
    throw new AppError(400, "INVALID_REQUEST", "Укажи код приглашения и своё имя в игре.");
  }

  const joinCode = body.join_code.trim();
  const displayName = body.display_name.trim();

  if (!/^[0-9]{6}$/.test(joinCode)) {
    throw new AppError(400, "INVALID_JOIN_CODE", "Код приглашения должен состоять из 6 цифр.");
  }
  if (displayName.length < 1 || displayName.length > 40) {
    throw new AppError(400, "INVALID_DISPLAY_NAME", "Имя должно содержать от 1 до 40 символов.");
  }

  return { joinCode, displayName };
}

function parseCreateBody(value: unknown): { name: string; displayName: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError(400, "INVALID_REQUEST", "Переданы некорректные данные.");
  }

  const body = value as Record<string, unknown>;
  if (
    typeof body.name !== "string" ||
    typeof body.display_name !== "string" ||
    Object.keys(body).some((key) => key !== "name" && key !== "display_name")
  ) {
    throw new AppError(
      400,
      "INVALID_REQUEST",
      "Укажи название игры и имя, которое увидят участники.",
    );
  }

  const name = body.name.trim();
  const displayName = body.display_name.trim();

  if (name.length < 3 || name.length > 50) {
    throw new AppError(400, "INVALID_ROOM_NAME", "Название игры должно содержать от 3 до 50 символов.");
  }
  if (displayName.length < 1 || displayName.length > 40) {
    throw new AppError(400, "INVALID_DISPLAY_NAME", "Имя должно содержать от 1 до 40 символов.");
  }

  return { name, displayName };
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse(request);

  try {
    const claims = await requireAuth(request);
    const supabase = getSupabaseAdmin();

    if (request.method === "GET") {
      const roomId = new URL(request.url).searchParams.get("room_id");

      if (roomId !== null) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomId)) {
          throw new AppError(400, "INVALID_ROOM_ID", "Некорректный идентификатор игры.");
        }

        const { data: membership, error: membershipError } = await supabase
          .from("room_members")
          .select("id")
          .eq("room_id", roomId)
          .eq("user_id", claims.sub)
          .eq("status", "active")
          .maybeSingle();

        if (membershipError) {
          console.error("rooms: membership check failed", { code: membershipError.code });
          throw new AppError(500, "ROOM_ACCESS_CHECK_FAILED", "Не удалось проверить доступ к игре.");
        }
        if (!membership) {
          throw new AppError(404, "ROOM_NOT_FOUND", "Игра не найдена или у тебя нет доступа.");
        }

        const participantId = new URL(request.url).searchParams.get("participant_id");

        if (participantId !== null) {
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(participantId)) {
            throw new AppError(400, "INVALID_PARTICIPANT_ID", "Некорректный идентификатор участника.");
          }

          const { data: participant, error: participantError } = await supabase
            .from("room_members")
            .select("user_id, display_name, role, joined_at")
            .eq("id", participantId)
            .eq("room_id", roomId)
            .eq("status", "active")
            .maybeSingle();

          if (participantError) {
            console.error("rooms: participant profile lookup failed", { code: participantError.code });
            throw new AppError(500, "PARTICIPANT_PROFILE_READ_FAILED", "Не удалось загрузить профиль участника.");
          }
          if (!participant) {
            throw new AppError(404, "PARTICIPANT_NOT_FOUND", "Участник не найден.");
          }

          const { data: user, error: userError } = await supabase
            .from("users")
            .select("first_name, last_name, username")
            .eq("id", participant.user_id)
            .maybeSingle();

          if (userError) {
            console.error("rooms: participant user lookup failed", { code: userError.code });
            throw new AppError(500, "PARTICIPANT_PROFILE_READ_FAILED", "Не удалось загрузить профиль участника.");
          }
          if (!user) {
            throw new AppError(404, "PARTICIPANT_PROFILE_NOT_FOUND", "Профиль участника не найден.");
          }

          return jsonResponse({
            profile: {
              display_name: participant.display_name,
              first_name: user.first_name,
              last_name: user.last_name,
              username: user.username,
              role: participant.role,
              joined_at: participant.joined_at,
            },
          }, 200, {}, request);
        }

        const { data: participants, error: participantsError } = await supabase
          .from("room_members")
          .select("id, user_id, display_name, role, status, joined_at")
          .eq("room_id", roomId)
          .eq("status", "active")
          .order("joined_at", { ascending: true });

        if (participantsError) {
          console.error("rooms: participants query failed", { code: participantsError.code });
          throw new AppError(500, "PARTICIPANTS_READ_FAILED", "Не удалось загрузить участников игры.");
        }

        const participantUserIds = [...new Set((participants ?? []).map((item) => item.user_id))];
        const usernamesByUserId = new Map<string, string | null>();

        if (participantUserIds.length > 0) {
          const { data: users, error: usersError } = await supabase
            .from("users")
            .select("id, username")
            .in("id", participantUserIds);

          if (usersError) {
            console.error("rooms: participant usernames query failed", { code: usersError.code });
            throw new AppError(500, "PARTICIPANTS_READ_FAILED", "Не удалось загрузить участников игры.");
          }

          for (const user of users ?? []) {
            usernamesByUserId.set(user.id, user.username);
          }
        }

        const publicParticipants = (participants ?? []).map(({ user_id, ...participant }) => ({
          ...participant,
          username: usernamesByUserId.get(user_id) ?? null,
        }));

        return jsonResponse({ participants: publicParticipants }, 200, {}, request);
      }

      const { data, error } = await supabase
        .from("room_members")
        .select(ROOM_SELECT)
        .eq("user_id", claims.sub)
        .eq("status", "active")
        .order("joined_at", { ascending: false })
        .limit(100);

      if (error) {
        console.error("rooms: list query failed", { code: error.code });
        throw new AppError(500, "ROOMS_READ_FAILED", "Не удалось загрузить список игр.");
      }

      const rooms = (data ?? []).map((row: Record<string, any>) => ({
        ...row.rooms,
        member: {
          display_name: row.display_name,
          role: row.role,
          status: row.status,
          joined_at: row.joined_at,
        },
      }));

      return jsonResponse({ rooms }, 200, {}, request);
    }

    if (request.method === "PATCH") {
      const contentType = request.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("application/json")) {
        throw new AppError(400, "INVALID_CONTENT_TYPE", "Ожидается JSON.");
      }
      let body: unknown;
      try {
        body = JSON.parse(await readBodyLimited(request));
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(400, "INVALID_JSON", "Не удалось прочитать данные запроса.");
      }
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        throw new AppError(400, "INVALID_REQUEST", "Переданы некорректные данные.");
      }
      const input = body as Record<string, unknown>;
      const allowedKeys = ["room_id", "name", "registration_open", "exclusions_enabled"];
      if (Object.keys(input).some((key) => !allowedKeys.includes(key)) ||
          typeof input.room_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.room_id)) {
        throw new AppError(400, "INVALID_REQUEST", "Укажи корректную игру и настройки.");
      }
      const updates: Record<string, unknown> = {};
      if ("name" in input) {
        if (typeof input.name !== "string" || input.name.trim().length < 3 || input.name.trim().length > 50) {
          throw new AppError(400, "INVALID_ROOM_NAME", "Название игры должно содержать от 3 до 50 символов.");
        }
        updates.name = input.name.trim();
      }
      if ("registration_open" in input) {
        if (typeof input.registration_open !== "boolean") {
          throw new AppError(400, "INVALID_REGISTRATION_SETTING", "Некорректная настройка регистрации.");
        }
        updates.registration_open = input.registration_open;
      }
      if ("exclusions_enabled" in input) {
        if (typeof input.exclusions_enabled !== "boolean") {
          throw new AppError(400, "INVALID_EXCLUSIONS_SETTING", "Некорректная настройка исключений.");
        }
        updates.exclusions_enabled = input.exclusions_enabled;
      }
      if (Object.keys(updates).length === 0) {
        throw new AppError(400, "EMPTY_UPDATE", "Нет настроек для изменения.");
      }

      const { data: membership, error: membershipError } = await supabase
        .from("room_members")
        .select("role")
        .eq("room_id", input.room_id)
        .eq("user_id", claims.sub)
        .eq("status", "active")
        .maybeSingle();
      if (membershipError) {
        console.error("rooms: organizer check failed", { code: membershipError.code });
        throw new AppError(500, "ROOM_ACCESS_CHECK_FAILED", "Не удалось проверить права доступа.");
      }
      if (!membership || membership.role !== "organizer") {
        throw new AppError(403, "ORGANIZER_REQUIRED", "Изменять настройки может только организатор.");
      }

      const { data: currentRoom, error: currentRoomError } = await supabase
        .from("rooms")
        .select("status")
        .eq("id", input.room_id)
        .maybeSingle();
      if (currentRoomError) {
        console.error("rooms: settings status lookup failed", { code: currentRoomError.code });
        throw new AppError(500, "ROOM_READ_FAILED", "Не удалось загрузить игру.");
      }
      if (!currentRoom || currentRoom.status !== "waiting") {
        throw new AppError(409, "ROOM_SETTINGS_LOCKED", "Настройки нельзя менять после начала игры.");
      }

      updates.updated_at = new Date().toISOString();
      const { data: updatedRoom, error: updateError } = await supabase
        .from("rooms")
        .update(updates)
        .eq("id", input.room_id)
        .select("id, name, join_code, status, registration_open, exclusions_enabled, created_at, updated_at")
        .single();
      if (updateError || !updatedRoom) {
        console.error("rooms: settings update failed", { code: updateError?.code });
        throw new AppError(500, "ROOM_UPDATE_FAILED", "Не удалось сохранить настройки игры.");
      }
      return jsonResponse({ room: updatedRoom }, 200, {}, request);
    }

    if (request.method === "POST") {
      const contentType = request.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("application/json")) {
        throw new AppError(400, "INVALID_CONTENT_TYPE", "Ожидается JSON.");
      }

      const declaredLength = Number(request.headers.get("content-length") ?? "0");
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        throw new AppError(413, "PAYLOAD_TOO_LARGE", "Размер запроса слишком большой.");
      }

      let body: unknown;
      try {
        body = JSON.parse(await readBodyLimited(request));
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(400, "INVALID_JSON", "Не удалось прочитать данные запроса.");
      }

      if (
        typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        "join_code" in body
      ) {
        const { joinCode, displayName } = parseJoinBody(body);
        const { data, error } = await supabase.rpc("join_room_with_code", {
          p_user_id: claims.sub,
          p_join_code: joinCode,
          p_display_name: displayName,
        });

        if (error || !data) {
          const message = error?.message ?? "";
          const code = error?.code;
          console.error("rooms: join RPC failed", { code });

          if (message.includes("invalid_join_code")) {
            throw new AppError(400, "INVALID_JOIN_CODE", "Проверь код приглашения.");
          }
          if (message.includes("invalid_display_name")) {
            throw new AppError(400, "INVALID_DISPLAY_NAME", "Проверь своё имя.");
          }
          if (message.includes("user_not_found") || code === "23503") {
            throw new AppError(404, "USER_NOT_FOUND", "Профиль пользователя не найден.");
          }
          if (message.includes("room_not_found")) {
            throw new AppError(404, "ROOM_NOT_FOUND", "Игра с таким кодом не найдена.");
          }
          if (message.includes("registration_closed")) {
            throw new AppError(409, "REGISTRATION_CLOSED", "Организатор закрыл регистрацию в этой игре.");
          }
          if (message.includes("room_not_accepting_members")) {
            throw new AppError(409, "ROOM_NOT_ACCEPTING_MEMBERS", "Эта игра уже началась или завершена.");
          }
          if (message.includes("already_member")) {
            throw new AppError(409, "ALREADY_MEMBER", "Ты уже состоишь в этой игре.");
          }
          if (message.includes("display_name_taken") || code === "23505") {
            throw new AppError(409, "DISPLAY_NAME_TAKEN", "Это имя уже занято в игре. Выбери другое.");
          }
          throw new AppError(500, "ROOM_JOIN_FAILED", "Не удалось присоединиться к игре. Попробуй позже.");
        }

        return jsonResponse({ room: data }, 201, {}, request);
      }

      const { name, displayName } = parseCreateBody(body);
      const { data, error } = await supabase.rpc("create_room_with_organizer", {
        p_owner_user_id: claims.sub,
        p_room_name: name,
        p_display_name: displayName,
      });

      if (error || !data) {
        const code = error?.code;
        const message = error?.message ?? "";
        console.error("rooms: create RPC failed", { code });

        if (message.includes("invalid_room_name")) {
          throw new AppError(400, "INVALID_ROOM_NAME", "Проверь название игры.");
        }
        if (message.includes("invalid_display_name")) {
          throw new AppError(400, "INVALID_DISPLAY_NAME", "Проверь отображаемое имя.");
        }
        if (message.includes("owner_user_not_found") || code === "23503") {
          throw new AppError(404, "USER_NOT_FOUND", "Профиль пользователя не найден.");
        }
        throw new AppError(500, "ROOM_CREATE_FAILED", "Не удалось создать игру. Попробуй позже.");
      }

      return jsonResponse({ room: data }, 201, {}, request);
    }

    throw new AppError(405, "METHOD_NOT_ALLOWED", "Метод не поддерживается.");
  } catch (error) {
    return errorResponse(error, request);
  }
});
