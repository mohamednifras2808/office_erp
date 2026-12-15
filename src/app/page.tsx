import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { requirePageContext } from "@/server/page-context";
import { getOverviewMetrics } from "@/server/services/overview";
import { currentPeriodMonthIST, formatDateIST, formatPeriodMonthLabel } from "@/lib/dates";
import { formatINR } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { user, branding } = await requirePageContext();
  const sp = await searchParams;
  const periodMonth =
    sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month)
      ? sp.month
      : currentPeriodMonthIST();

  const metrics = await getOverviewMetrics(periodMonth);

  return (
    <AppShell user={user} initialBranding={branding}>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Overview</h1>
            <p className="text-sm text-slate-600">
              Payroll &amp; collections summary for {formatPeriodMonthLabel(periodMonth)}
            </p>
          </div>
          <form method="GET" className="flex items-end gap-2">
            <div>
              <label htmlFor="overview-month" className="block text-xs font-medium text-slate-700">
                Payroll month
              </label>
              <input
                id="overview-month"
                name="month"
                type="month"
                defaultValue={periodMonth}
                className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              />
            </div>
            <button
              type="submit"
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Load
            </button>
          </form>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Link
            href="/employees?status=ACTIVE"
            className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-[#0f4c5c]/50"
          >
            <p className="text-xs font-medium text-slate-500">Active employees</p>
            <p className="mt-1.5 text-2xl font-semibold text-slate-900">
              {metrics.activeEmployees}
            </p>
            <p className="mt-1 text-xs text-[#0f4c5c]">View roster &rarr;</p>
          </Link>

          <Link
            href={`/payments?tab=salary&status=PAID&month=${periodMonth}`}
            className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-[#0f4c5c]/50"
          >
            <p className="text-xs font-medium text-slate-500">Salary paid</p>
            <p className="mt-1.5 text-2xl font-semibold text-emerald-700">
              {formatINR(metrics.salaryPaid)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              of {formatINR(metrics.salaryTotal)}
            </p>
          </Link>

          <Link
            href={`/payments?tab=salary&status=UNPAID&month=${periodMonth}`}
            className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-[#0f4c5c]/50"
          >
            <p className="text-xs font-medium text-slate-500">Salary pending</p>
            <p className="mt-1.5 text-2xl font-semibold text-amber-700">
              {formatINR(metrics.salaryPending)}
            </p>
            <p className="mt-1 text-xs text-[#0f4c5c]">Record salary payments &rarr;</p>
          </Link>

          <Link
            href={`/payments?tab=client&status=PAID&month=${periodMonth}`}
            className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-[#0f4c5c]/50"
          >
            <p className="text-xs font-medium text-slate-500">Client received</p>
            <p className="mt-1.5 text-2xl font-semibold text-emerald-700">
              {formatINR(metrics.clientReceived)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              of {formatINR(metrics.clientTotal)}
            </p>
          </Link>

          <Link
            href={`/payments?tab=client&status=UNPAID&month=${periodMonth}`}
            className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-[#0f4c5c]/50"
          >
            <p className="text-xs font-medium text-slate-500">Client pending</p>
            <p className="mt-1.5 text-2xl font-semibold text-amber-700">
              {formatINR(metrics.clientPending)}
            </p>
            <p className="mt-1 text-xs text-[#0f4c5c]">Record collections &rarr;</p>
          </Link>
        </div>

        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent payment activity</h2>
            <Link href="/payments" className="text-xs font-medium text-[#0f4c5c] hover:underline">
              Open Payments
            </Link>
          </div>

          {metrics.recentPayments.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              No payments recorded yet. Start by calculating payroll or creating a client invoice in{" "}
              <Link href="/payments" className="text-[#0f4c5c] underline">
                Payments
              </Link>
              .
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Party</th>
                    <th className="px-4 py-2.5">Month</th>
                    <th className="px-4 py-2.5">Method</th>
                    <th className="px-4 py-2.5">Note</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {metrics.recentPayments.map((p) => (
                    <tr key={`${p.kind}-${p.id}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                        {formatDateIST(p.paymentDate)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                            p.kind === "SALARY"
                              ? "bg-slate-100 text-slate-700"
                              : "bg-sky-50 text-sky-800"
                          }`}
                        >
                          {p.kind === "SALARY" ? "Salary" : "Client"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{p.partyName}</td>
                      <td className="px-4 py-2.5 text-slate-600">{p.periodMonth}</td>
                      <td className="px-4 py-2.5 text-slate-600">{p.method}</td>
                      <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">
                        {p.note ?? "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-slate-900 whitespace-nowrap">
                        {formatINR(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
