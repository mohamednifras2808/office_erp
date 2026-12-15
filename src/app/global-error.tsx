"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <main className="flex min-h-screen items-center justify-center px-4">
          <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <h1 className="text-lg font-semibold">Application error</h1>
            <p className="mt-2 text-sm text-slate-600">
              The application encountered a serious error. Reload the page to continue.
            </p>
            <button
              type="button"
              onClick={() => reset()}
              className="mt-5 rounded-md bg-[#0f4c5c] px-4 py-2 text-sm font-medium text-white hover:bg-[#0b3a46]"
            >
              Reload application
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
