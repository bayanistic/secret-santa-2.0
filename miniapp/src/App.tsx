import { useEffect, useState } from "react";
import type { FormEvent } from "react";

const SUPABASE_URL = "https://kzhnbasfaooqvszpuphr.supabase.co";

type UserProfile = {
  id: string;
  telegram_id: number;
  first_name: string;
  last_name: string | null;
  username: string | null;
  created_at?: string;
};

type Room = {
  id: string;
  name: string;
  join_code: string;
  status: string;
  registration_open: boolean;
  exclusions_enabled: boolean;
  created_at: string;
  member: {
    display_name: string;
    role: "organizer" | "participant";
    status: string;
    joined_at?: string;
  };
};

type RoomParticipant = {
  id: string;
  display_name: string;
  role: "organizer" | "participant";
  status: string;
  joined_at: string;
};

type ParticipantProfile = {
  display_name: string;
  first_name: string;
  last_name: string | null;
  username: string | null;
  role: "organizer" | "participant";
  joined_at: string;
};

type AuthState =
  | { status: "loading" }
  | { status: "demo" }
  | { status: "authenticated"; user: UserProfile; accessToken: string }
  | { status: "error"; message: string };

type AppProps = {
  telegramInitData?: string;
  telegramSdkError?: boolean;
};

async function readResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as
    | (T & {
        error?: string | { code?: string; message?: string };
        message?: string;
      })
    | null;

  if (!response.ok) {
    const nestedError =
      payload?.error && typeof payload.error === "object"
        ? payload.error.message
        : undefined;
    const errorText =
      payload?.message ||
      nestedError ||
      (typeof payload?.error === "string" ? payload.error : undefined);

    throw new Error(
      errorText || "Не удалось связаться с сервером. Попробуйте позже.",
    );
  }

  if (!payload) {
    throw new Error("Сервер вернул некорректный ответ.");
  }

  return payload;
}

function statusLabel(status: string): string {
  switch (status) {
    case "waiting":
      return "Ожидает участников";
    case "started":
      return "Игра началась";
    case "finished":
      return "Завершена";
    case "cancelled":
      return "Отменена";
    default:
      return "Статус неизвестен";
  }
}

export default function App({
  telegramInitData,
  telegramSdkError = false,
}: AppProps) {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [roomsError, setRoomsError] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [participantsLoading, setParticipantsLoading] = useState(false);
  const [participantsError, setParticipantsError] = useState("");
  const [participantProfile, setParticipantProfile] = useState<ParticipantProfile | null>(null);
  const [participantProfileLoading, setParticipantProfileLoading] = useState(false);
  const [participantProfileError, setParticipantProfileError] = useState("");

  useEffect(() => {
    if (!telegramInitData) {
      setAuth(
        telegramSdkError
          ? {
              status: "error",
              message:
                "Не удалось запустить Telegram SDK. Закройте приложение и откройте его заново из Telegram.",
            }
          : { status: "demo" },
      );
      return;
    }

    let active = true;

    async function authenticate() {
      try {
        const authResponse = await fetch(
          `${SUPABASE_URL}/functions/v1/telegram-auth`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ initData: telegramInitData }),
          },
        );

        const authPayload = await readResponse<{ access_token: string }>(
          authResponse,
        );

        if (!authPayload.access_token) {
          throw new Error("Сервер не вернул токен авторизации.");
        }

        const profileResponse = await fetch(
          `${SUPABASE_URL}/functions/v1/profile`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${authPayload.access_token}`,
            },
          },
        );

        const profilePayload = await readResponse<{ user: UserProfile }>(
          profileResponse,
        );

        if (!profilePayload.user) {
          throw new Error("Не удалось загрузить профиль пользователя.");
        }

        if (active) {
          setAuth({
            status: "authenticated",
            user: profilePayload.user,
            accessToken: authPayload.access_token,
          });
        }
      } catch (error) {
        if (active) {
          setAuth({
            status: "error",
            message:
              error instanceof Error
                ? error.message
                : "Не удалось выполнить авторизацию.",
          });
        }
      }
    }

    void authenticate();

    return () => {
      active = false;
    };
  }, [telegramInitData, telegramSdkError]);

  useEffect(() => {
    if (auth.status !== "authenticated") return;

    const accessToken = auth.accessToken;
    let active = true;

    async function loadRooms() {
      setRoomsLoading(true);
      setRoomsError("");
      try {
        const response = await fetch(`${SUPABASE_URL}/functions/v1/rooms`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });
        const payload = await readResponse<{ rooms: Room[] }>(response);
        if (active) setRooms(payload.rooms ?? []);
      } catch (error) {
        if (active) {
          setRoomsError(
            error instanceof Error
              ? error.message
              : "Не удалось загрузить игры.",
          );
        }
      } finally {
        if (active) setRoomsLoading(false);
      }
    }

    void loadRooms();
    return () => {
      active = false;
    };
  }, [auth]);

  async function openRoom(room: Room) {
    if (auth.status !== "authenticated") return;

    setSelectedRoom(room);
    setParticipants([]);
    setParticipantsError("");
    setParticipantsLoading(true);

    try {
      const response = await fetch(
        `${SUPABASE_URL}/functions/v1/rooms?room_id=${encodeURIComponent(room.id)}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${auth.accessToken}` },
        },
      );
      const payload = await readResponse<{ participants: RoomParticipant[] }>(response);
      setParticipants(payload.participants ?? []);
    } catch (error) {
      setParticipantsError(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить участников игры.",
      );
    } finally {
      setParticipantsLoading(false);
    }
  }

  async function openParticipant(participant: RoomParticipant) {
    if (auth.status !== "authenticated" || !selectedRoom) return;

    setParticipantProfile(null);
    setParticipantProfileError("");
    setParticipantProfileLoading(true);

    try {
      const params = new URLSearchParams({
        room_id: selectedRoom.id,
        participant_id: participant.id,
      });
      const endpoint = SUPABASE_URL + "/functions/v1/rooms?" + params.toString();
      const response = await fetch(endpoint, {
        method: "GET",
        headers: { Authorization: "Bearer " + auth.accessToken },
      });
      const payload = await readResponse<{ profile: ParticipantProfile }>(response);
      setParticipantProfile(payload.profile);
    } catch (error) {
      setParticipantProfileError(
        error instanceof Error ? error.message : "Не удалось загрузить профиль участника.",
      );
    } finally {
      setParticipantProfileLoading(false);
    }
  }

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (auth.status !== "authenticated" || creating) return;

    setCreating(true);
    setCreateError("");
    setCreatedRoom(null);

    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/rooms`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.accessToken}`,
        },
        body: JSON.stringify({
          name: roomName.trim(),
          display_name: displayName.trim(),
        }),
      });
      const payload = await readResponse<{ room: Room }>(response);
      setCreatedRoom(payload.room);
      setRooms((current) => [payload.room, ...current]);
      setRoomName("");
      setDisplayName("");
      setShowCreateForm(false);
    } catch (error) {
      setCreateError(
        error instanceof Error
          ? error.message
          : "Не удалось создать игру. Попробуйте ещё раз.",
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="min-h-screen bg-forest px-5 py-8 text-cream">
      <section className="mx-auto flex w-full max-w-lg flex-col">
        <header className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-cranberry text-3xl shadow-lg shadow-black/20">
            🎁
          </div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            Secret Santa
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-cream">
            Тайный Санта
          </h1>
        </header>

        {auth.status === "loading" && (
          <div className="rounded-2xl border border-gold-light bg-gold px-5 py-4 text-center text-sm font-medium text-ink shadow-lg shadow-black/10" role="status">
            Подключаемся к Telegram…
          </div>
        )}

        {auth.status === "demo" && (
          <div className="rounded-2xl border border-gold-light bg-gold px-5 py-5 text-ink shadow-lg shadow-black/10">
            <h2 className="text-lg font-bold">Предварительный просмотр</h2>
            <p className="mt-2 text-sm leading-6">
              Чтобы создавать игры и участвовать в обмене подарками, откройте приложение через Telegram.
            </p>
          </div>
        )}

        {auth.status === "authenticated" && (
          <>
            <div className="mb-6 rounded-2xl border border-gold-light bg-gold px-5 py-4 text-ink shadow-lg shadow-black/10">
              <p className="text-xs font-bold uppercase tracking-wider text-forest">
                Привет, {auth.user.first_name}!
              </p>
              <p className="mt-1 text-lg font-semibold">Твои игры</p>
              <p className="mt-1 text-sm text-ink-muted">
                Создай игру или открой уже существующую.
              </p>
            </div>

            {selectedRoom ? (
              <section className="rounded-2xl border border-gold-light bg-gold px-5 py-5 text-ink shadow-lg shadow-black/10">
                <button
                  type="button"
                  onClick={() => setSelectedRoom(null)}
                  className="mb-5 rounded-xl bg-forest/10 px-4 py-2 text-sm font-bold text-forest"
                >
                  ← К списку игр
                </button>
                <p className="text-xs font-bold uppercase tracking-wider text-forest">Игра</p>
                <h2 className="mt-1 text-2xl font-bold">{selectedRoom.name}</h2>
                <p className="mt-3 text-sm text-ink-muted">{statusLabel(selectedRoom.status)}</p>
                <div className="mt-5 rounded-xl bg-white/60 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">Код приглашения</p>
                  <p className="mt-1 text-3xl font-bold tracking-[0.2em]">{selectedRoom.join_code}</p>
                </div>
                <div className="mt-4 space-y-3 text-sm">
                  <p><span className="font-semibold">Твоё имя:</span> {selectedRoom.member.display_name}</p>
                  <p><span className="font-semibold">Твоя роль:</span> {selectedRoom.member.role === "organizer" ? "Организатор" : "Участник"}</p>
                  <p><span className="font-semibold">Регистрация:</span> {selectedRoom.registration_open ? "Открыта" : "Закрыта"}</p>
                  <p><span className="font-semibold">Исключения:</span> {selectedRoom.exclusions_enabled ? "Включены" : "Выключены"}</p>
                </div>

                {participantProfileLoading && (
                  <p className="mt-5 rounded-xl bg-white/60 p-4 text-sm text-ink-muted" role="status">Загружаем профиль…</p>
                )}
                {participantProfileError && (
                  <p className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{participantProfileError}</p>
                )}
                {participantProfile && (
                  <div className="mt-5 rounded-xl border border-forest/15 bg-white/60 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-lg font-bold">Профиль участника</h3>
                      <button type="button" onClick={() => setParticipantProfile(null)} className="rounded-lg bg-forest/10 px-3 py-1 text-sm font-semibold text-forest">Закрыть</button>
                    </div>
                    <p className="mt-3 text-xl font-bold">{participantProfile.display_name}</p>
                    <p className="mt-1 text-sm text-ink-muted">
                      {[participantProfile.first_name, participantProfile.last_name].filter(Boolean).join(" ") || "Имя не указано"}
                    </p>
                    {participantProfile.username && (
                      <p className="mt-2 text-sm text-forest">@{participantProfile.username}</p>
                    )}
                    <p className="mt-3 text-sm"><span className="font-semibold">Роль:</span> {participantProfile.role === "organizer" ? "Организатор" : "Участник"}</p>
                    <p className="mt-1 text-sm"><span className="font-semibold">В игре с:</span> {new Date(participantProfile.joined_at).toLocaleDateString("ru-RU")}</p>
                  </div>
                )}

                <div className="mt-6 border-t border-forest/15 pt-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold">Участники</h3>
                    <span className="rounded-full bg-forest/10 px-3 py-1 text-xs font-bold text-forest">
                      {participants.length}
                    </span>
                  </div>
                  {participantsLoading && (
                    <p className="mt-3 text-sm text-ink-muted" role="status">Загружаем участников…</p>
                  )}
                  {participantsError && (
                    <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
                      {participantsError}
                    </p>
                  )}
                  {!participantsLoading && !participantsError && (
                    <ul className="mt-3 space-y-2">
                      {participants.map((participant) => (
                        <li key={participant.id} className="flex items-center justify-between rounded-xl bg-white/60 px-3 py-3">
                          <button type="button" onClick={() => void openParticipant(participant)} className="text-left font-semibold text-forest underline-offset-2 hover:underline">{participant.display_name}</button>
                          <span className="text-xs text-ink-muted">
                            {participant.role === "organizer" ? "Организатор" : "Участник"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            ) : (
              <>
            {createdRoom && (
              <div className="mb-5 rounded-2xl border-2 border-gold-light bg-gold px-5 py-5 text-ink shadow-lg shadow-black/10">
                <p className="text-sm font-semibold text-forest">Игра создана!</p>
                <h2 className="mt-1 text-xl font-bold">{createdRoom.name}</h2>
                <p className="mt-4 text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Код приглашения
                </p>
                <p className="mt-1 text-3xl font-bold tracking-[0.2em]">
                  {createdRoom.join_code}
                </p>
                <p className="mt-2 text-sm text-ink-muted">
                  Передай этот код друзьям, чтобы они могли найти игру.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setShowCreateForm((value) => !value);
                setCreateError("");
                setCreatedRoom(null);
              }}
              className="mb-5 w-full rounded-2xl bg-cranberry px-5 py-4 text-base font-bold text-white shadow-lg shadow-black/20 transition active:scale-[0.99]"
            >
              {showCreateForm ? "Закрыть форму" : "＋ Создать игру"}
            </button>

            {showCreateForm && (
              <form
                onSubmit={handleCreateRoom}
                className="mb-6 rounded-2xl border border-gold-light bg-gold p-5 text-ink shadow-lg shadow-black/10"
              >
                <h2 className="text-lg font-bold">Новая игра</h2>
                <label className="mt-4 block text-sm font-semibold" htmlFor="room-name">
                  Название игры
                </label>
                <input
                  id="room-name"
                  value={roomName}
                  onChange={(event) => setRoomName(event.target.value)}
                  minLength={3}
                  maxLength={50}
                  required
                  placeholder="Например, Новый год с друзьями"
                  className="mt-2 w-full rounded-xl border border-forest/20 bg-white px-4 py-3 text-base text-ink outline-none focus:border-cranberry focus:ring-2 focus:ring-cranberry/20"
                />
                <label className="mt-4 block text-sm font-semibold" htmlFor="display-name">
                  Твоё имя в этой игре
                </label>
                <input
                  id="display-name"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  minLength={1}
                  maxLength={40}
                  required
                  placeholder="Например, Саша"
                  className="mt-2 w-full rounded-xl border border-forest/20 bg-white px-4 py-3 text-base text-ink outline-none focus:border-cranberry focus:ring-2 focus:ring-cranberry/20"
                />
                <p className="mt-2 text-xs leading-5 text-ink-muted">
                  Это имя увидят участники игры. Имя профиля Telegram не изменится.
                </p>
                {createError && (
                  <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
                    {createError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={creating || roomName.trim().length < 3 || !displayName.trim()}
                  className="mt-5 w-full rounded-xl bg-cranberry px-4 py-3 font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {creating ? "Создаём игру…" : "Создать игру"}
                </button>
              </form>
            )}

            {roomsError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
                {roomsError}
              </div>
            )}

            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Мои игры</h2>
              {roomsLoading && <span className="text-xs text-cream/70">Загрузка…</span>}
            </div>

            {!roomsLoading && rooms.length === 0 && !roomsError && (
              <div className="rounded-2xl border border-gold-light/50 bg-white/5 px-5 py-8 text-center">
                <div className="text-3xl">🎄</div>
                <p className="mt-3 font-semibold">Пока нет игр</p>
                <p className="mt-1 text-sm leading-6 text-cream/70">
                  Создай первую игру и пригласи друзей.
                </p>
              </div>
            )}

            <div className="space-y-3">
              {rooms.map((room) => (
                <button
                  type="button"
                  key={room.id}
                  onClick={() => void openRoom(room)}
                  className="block w-full rounded-2xl border border-gold-light bg-gold px-5 py-4 text-left text-ink shadow-lg shadow-black/10 transition active:scale-[0.99]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-lg font-bold">{room.name}</h3>
                    <span className="shrink-0 rounded-full bg-forest/10 px-3 py-1 text-xs font-semibold text-forest">
                      {statusLabel(room.status)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-ink-muted">
                    Ты — {room.member.display_name}
                    {room.member.role === "organizer" ? " · организатор" : ""}
                  </p>
                  <p className="mt-3 text-xs font-bold uppercase tracking-wider text-ink-muted">
                    Код игры: <span className="ml-1 text-base tracking-widest text-forest">{room.join_code}</span>
                  </p>
                </button>
              ))}
            </div>
              </>
            )}
          </>
        )}

        {auth.status === "error" && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800 shadow-lg shadow-black/10" role="alert">
            {auth.message}
          </div>
        )}
      </section>
    </main>
  );
}
