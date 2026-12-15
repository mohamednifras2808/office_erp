import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center">
      <h1 className="text-xl font-semibold text-slate-900">Page not found</h1>
      <p className="mt-1 text-sm text-slate-600">
        The requested page does not exist.
      </p>
      <Link
        href="/"
        className="mt-4 rounded-md bg-[#0f4c5c] px-4 py-2 text-sm font-medium text-white hover:bg-[#0b3a46]"
      >
        Return to Overview
      </Link>
    </div>
  );
}
