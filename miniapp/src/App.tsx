export default function App() {
  return (
    <main className="min-h-screen bg-snow px-5 py-10 text-midnight">
      <section className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-cranberry text-4xl shadow-lg">
          🎁
        </div>
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-pine">
          Secret Santa
        </p>
        <h1 className="text-4xl font-bold tracking-tight">Тайный Санта</h1>
        <p className="mt-4 max-w-sm text-base leading-7 text-slate-600">
          Здесь будет твой праздничный обмен подарками. Скоро начнём!
        </p>
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm text-slate-500 shadow-sm">
          Приложение готовится к запуску
        </div>
      </section>
    </main>
  );
}
