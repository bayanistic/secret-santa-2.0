import { useEffect, useState } from "react";

const SUPABASE_URL = "https://kzhnbasfaooqvszpuphr.supabase.co";

type UserProfile = {
  id: string;
  telegram_id: number;
  first_name: string;
  last_name: string | null;
  username: string | null;
  created_at?: string;
};

type AuthState =
  | { status: "loading" }
  | { status: "demo" }
  | { status: "authenticated"; user: UserProfile }
  | { status: "error"; message: string };

type AppProps = {
  telegramInitData?: string;
  telegramSdkError?: boolean;
};

async function readResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: string; message?: string })
    | null;

  if (!response.ok) {
    throw new Error(
      payload?.message ||
        payload?.error ||
        "Не удалось связаться с сервером. Попробуйте позже.",
    );
  }

  if (!payload) {
    throw new Error("Сервер вернул некорректный ответ.");
  }

  return payload;
}

export default function App({
  telegramInitData,
  telegramSdkError = false,
}: AppProps) {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });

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

        const authPayload = await readResponse<{
          access_token: string;
        }>(authResponse);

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
          setAuth({ status: "authenticated", user: profilePayload.user });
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

  return (
    <main className="min-h-screen bg-forest px-5 py-10 text-cream">
      <section className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-cranberry text-4xl shadow-lg shadow-black/20">
          🎁
        </div>
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-gold">
          Secret Santa
        </p>
        <h1 className="text-4xl font-bold tracking-tight text-cream">
          Тайный Санта
        </h1>

        {auth.status === "loading" && (
          <div
            className="mt-8 rounded-2xl border border-gold-light bg-gold px-5 py-4 text-sm font-medium text-ink shadow-lg shadow-black/10"
            role="status"
          >
            Подключаемся к Telegram…
          </div>
        )}

        {auth.status === "demo" && (
          <>
            <p className="mt-4 max-w-sm text-base leading-7 text-cream/85">
              Это предварительный просмотр приложения. Чтобы войти и
              пользоваться обменом подарками, откройте Тайного Санту через
              Telegram.
            </p>
            <div className="mt-8 rounded-2xl border border-gold-light bg-gold px-5 py-3 text-sm font-medium text-ink shadow-lg shadow-black/10">
              Демонстрационный режим · личные данные недоступны
            </div>
          </>
        )}

        {auth.status === "authenticated" && (
          <>
            <p className="mt-4 text-base text-cream/90">
              Добро пожаловать, {auth.user.first_name}!
            </p>
            <div className="mt-8 w-full rounded-2xl border border-gold-light bg-gold px-5 py-5 text-left text-ink shadow-lg shadow-black/10">
              <p className="text-xs font-bold uppercase tracking-wider text-forest">
                Ваш профиль
              </p>
              <p className="mt-2 text-lg font-semibold">
                {[auth.user.first_name, auth.user.last_name]
                  .filter(Boolean)
                  .join(" ")}
              </p>
              {auth.user.username && (
                <p className="mt-1 text-sm text-ink-muted">
                  @{auth.user.username}
                </p>
              )}
              <p className="mt-4 text-sm font-medium text-forest">
                Telegram успешно авторизовал вас
              </p>
            </div>
          </>
        )}

        {auth.status === "error" && (
          <div
            className="mt-8 w-full rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800 shadow-lg shadow-black/10"
            role="alert"
          >
            {auth.message}
          </div>
        )}
      </section>
    </main>
  );
}
