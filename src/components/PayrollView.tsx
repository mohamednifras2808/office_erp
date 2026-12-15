"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Calculator, Lock, Unlock } from "lucide-react";
import type { PayrollRunDTO } from "@/server/services/payroll";
import { ConfirmReasonDialog } from "./ConfirmDialog";
import { formatINR } from "@/lib/money";
import { formatDateTimeIST, formatPeriodMonthLabel } from "@/lib/dates";
import { useWorkspace } from "./AppShell";

export function PayrollView({ initialMonth }: { initialMonth: string }) {
  const { user } = useWorkspace();
  const canCalculate = user.role === "PAYROLL" || user.role === "APPROVER";
  const canApprove = user.role === "APPROVER";

  const [periodMonth, setPeriodMonth] = useState(initialMonth);
  const [current, setCurrent] = useState<PayrollRunDTO | null>(null);
  const [versions, setVersions] = useState<
    Array<{
      id: string;
      version: number;
      status: string;
      createdAt: string;
      lockedAt: string | null;
      reopenReason: string | null;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reopenOpen, setReopenOpen] = useState(false);

  const loadPayroll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/payroll?periodMonth=${periodMonth}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to load payroll");
      setCurrent(data.current);
      setVersions(data.versions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load payroll");
    } finally {
      setLoading(false);
    }
  }, [periodMonth]);

  useEffect(() => {
    loadPayroll();
  }, [loadPayroll]);

  async function handleCalculate() {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodMonth }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Calculation failed");
      setFeedback(`Calculated payroll draft v${data.run.version} for ${periodMonth}.`);
      await loadPayroll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Calculation failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleLock() {
    if (!current) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const idempotencyKey = `lock-${current.id}-${current.version}`;
      const res = await fetch(`/api/payroll/${current.id}/lock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Lock failed");
      setFeedback(`Locked payroll v${data.run.version} for ${periodMonth}.`);
      await loadPayroll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lock failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleReopen(reason: string) {
    if (!current) return;
    const res = await fetch(`/api/payroll/${current.id}/reopen`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? "Reopen failed");
    setReopenOpen(false);
    setFeedback(`Reopened payroll v${data.run.version}. You can now recalculate a new draft.`);
    await loadPayroll();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Payroll</h1>
          <p className="text-sm text-slate-600">
            {formatPeriodMonthLabel(periodMonth)} &middot; Calculate draft, review exceptions, and lock
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="pay-month" className="block text-xs font-medium text-slate-700">
              Payroll month
            </label>
            <input
              id="pay-month"
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>

          {canCalculate && current?.status !== "LOCKED" && (
            <button
              type="button"
              disabled={busy}
              onClick={handleCalculate}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0f4c5c] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#0b3a46] disabled:opacity-50"
            >
              <Calculator className="h-4 w-4" aria-hidden="true" />
              <span>{current ? "Recalculate draft" : "Calculate draft"}</span>
            </button>
          )}

          {canApprove && current?.status === "DRAFT" && (
            <button
              type="button"
              disabled={busy}
              onClick={handleLock}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-700 bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>Lock payroll</span>
            </button>
          )}

          {canApprove && current?.status === "LOCKED" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setReopenOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-600 bg-white px-3.5 py-2 text-sm font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50"
            >
              <Unlock className="h-4 w-4" aria-hidden="true" />
              <span>Reopen payroll</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {feedback}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Loading payroll...
        </div>
      ) : !current ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          No payroll run calculated for {formatPeriodMonthLabel(periodMonth)} yet.
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-xs font-medium text-slate-500">Run status</p>
              <p className="mt-1 text-lg font-semibold text-slate-900">
                v{current.version} &middot; {current.status}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-xs font-medium text-slate-500">Gross total</p>
              <p className="mt-1 text-lg font-semibold text-slate-900">
                {formatINR(current.grossTotal)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-xs font-medium text-slate-500">Total deductions</p>
              <p className="mt-1 text-lg font-semibold text-amber-700">
                {formatINR(current.deductionTotal)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-xs font-medium text-slate-500">Net payable</p>
              <p className="mt-1 text-lg font-semibold text-emerald-700">
                {formatINR(current.netTotal)}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Employee</th>
                    <th className="px-4 py-2.5">Site</th>
                    <th className="px-4 py-2.5 text-right">Days / Offs</th>
                    <th className="px-4 py-2.5 text-right">Extra / OT</th>
                    <th className="px-4 py-2.5 text-right">Gross</th>
                    <th className="px-4 py-2.5 text-right">Deductions</th>
                    <th className="px-4 py-2.5 text-right">Net</th>
                    <th className="px-4 py-2.5">Exceptions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {current.lines.map((line) => (
                    <tr key={line.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {line.employeeName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {line.siteName ?? "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-700">
                        {line.presentDays} + {line.weeklyOffs}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-700">
                        {line.extraDuties}d / {line.overtimeHours}h
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-900">
                        {formatINR(line.grossPay)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-amber-700">
                        {formatINR(
                          (Number(line.advanceDeduction) + Number(line.otherDeduction)).toFixed(2)
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900">
                        {formatINR(line.netPay)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-amber-700">
                        {line.exceptions ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {versions.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">Payroll version history</h2>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {versions.map((v) => (
                  <li key={v.id}>
                    Version {v.version} &middot; <strong>{v.status}</strong> &middot; Created{" "}
                    {formatDateTimeIST(v.createdAt)}
                    {v.lockedAt ? ` · Locked ${formatDateTimeIST(v.lockedAt)}` : ""}
                    {v.reopenReason ? ` · Reopen reason: ${v.reopenReason}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <ConfirmReasonDialog
        open={reopenOpen}
        title={`Reopen payroll v${current?.version ?? ""}`}
        description="Reopening a locked payroll marks this version as REOPENED and logs your reason in the audit history so a new draft can be calculated."
        confirmLabel="Reopen payroll"
        onCancel={() => setReopenOpen(false)}
        onConfirm={handleReopen}
      />
    </div>
  );
}
