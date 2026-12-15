"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import type { AdvanceDTO } from "@/server/services/advances";
import type { EmployeeDTO } from "@/server/services/employees";
import { formatINR } from "@/lib/money";
import { formatDateIST, todayDateInputIST } from "@/lib/dates";
import { useWorkspace } from "./AppShell";
import { ConfirmReasonDialog } from "./ConfirmDialog";

export function AdvancesView({ employees }: { employees: EmployeeDTO[] }) {
  const { user } = useWorkspace();
  const canEdit = user.role === "PAYROLL" || user.role === "APPROVER";
  const canDelete = user.role === "APPROVER";

  const [items, setItems] = useState<AdvanceDTO[]>([]);
  const [status, setStatus] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdvanceDTO | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdvanceDTO | null>(null);
  const [form, setForm] = useState({
    employeeId: employees[0]?.id ?? "",
    type: "ADVANCE" as "ADVANCE" | "LOAN" | "UNIFORM_RECOVERY" | "DEDUCTION",
    amount: "",
    remaining: "",
    monthlyEmi: "0",
    effectiveDate: todayDateInputIST(),
    status: "ACTIVE" as "ACTIVE" | "SETTLED" | "CANCELLED",
    reason: "",
    notes: "",
  });

  const loadAdvances = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ status, pageSize: "50" });
      const res = await fetch(`/api/advances?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to load advances");
      setItems(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load advances");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    loadAdvances();
  }, [loadAdvances]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const url = editing ? `/api/advances/${editing.id}` : "/api/advances";
    const method = editing ? "PATCH" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to save advance");
      return;
    }
    setModalOpen(false);
    setFeedback(editing ? "Advance updated (audit logged)" : "Advance recorded");
    await loadAdvances();
  }

  async function confirmDelete(reason: string) {
    if (!deleteTarget) return;
    const res = await fetch(`/api/advances/${deleteTarget.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? "Failed to delete advance");
    setDeleteTarget(null);
    setFeedback("Advance deleted and audit logged.");
    await loadAdvances();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Advances &amp; deductions</h1>
          <p className="text-sm text-slate-600">
            Track salary advances, loans, uniform recoveries, and EMI schedules
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setForm({
                employeeId: employees[0]?.id ?? "",
                type: "ADVANCE",
                amount: "",
                remaining: "",
                monthlyEmi: "0",
                effectiveDate: todayDateInputIST(),
                status: "ACTIVE",
                reason: "",
                notes: "",
              });
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0f4c5c] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#0b3a46]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Record advance</span>
          </button>
        )}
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

      <div className="flex items-end gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div>
          <label htmlFor="adv-status" className="block text-xs font-medium text-slate-700">
            Status
          </label>
          <select
            id="adv-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="ALL">All</option>
            <option value="ACTIVE">Active</option>
            <option value="SETTLED">Settled</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5 text-right">Remaining</th>
                <th className="px-4 py-2.5 text-right">Monthly EMI</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5">Status</th>
                {(canEdit || canDelete) && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Loading advances...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No advances or deductions recorded.
                  </td>
                </tr>
              ) : (
                items.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                      {formatDateIST(a.effectiveDate)}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{a.employeeName}</td>
                    <td className="px-4 py-2.5 text-slate-700">{a.type}</td>
                    <td className="px-4 py-2.5 text-right font-medium text-slate-900">
                      {formatINR(a.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-700 font-medium">
                      {formatINR(a.remaining)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-700">
                      {formatINR(a.monthlyEmi)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">{a.reason}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                          a.status === "ACTIVE"
                            ? "bg-amber-50 text-amber-800"
                            : a.status === "SETTLED"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    {(canEdit || canDelete) && (
                      <td className="px-4 py-2.5 text-right">
                        <span className="inline-flex items-center gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Edit advance for ${a.employeeName}`}
                              onClick={() => {
                                setEditing(a);
                                setForm({
                                  employeeId: a.employeeId,
                                  type: a.type,
                                  amount: a.amount,
                                  remaining: a.remaining,
                                  monthlyEmi: a.monthlyEmi,
                                  effectiveDate: a.effectiveDate,
                                  status: a.status,
                                  reason: "",
                                  notes: a.notes ?? "",
                                });
                                setModalOpen(true);
                              }}
                              className="rounded p-1 text-slate-600 hover:bg-slate-100"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              aria-label={`Delete advance for ${a.employeeName}`}
                              onClick={() => setDeleteTarget(a)}
                              className="rounded p-1 text-red-600 hover:bg-red-100"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="adv-modal-title">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-5 shadow-lg">
            <h2 id="adv-modal-title" className="text-base font-semibold text-slate-900">
              {editing ? `Edit advance (${editing.employeeName})` : "Record advance / deduction"}
            </h2>
            <form onSubmit={handleSubmit} className="mt-4 grid gap-3 sm:grid-cols-2">
              {!editing && (
                <div className="sm:col-span-2">
                  <label htmlFor="adv-emp" className="block text-xs font-medium text-slate-700">Employee *</label>
                  <select id="adv-emp" required value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                    {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="adv-type" className="block text-xs font-medium text-slate-700">Type</label>
                <select id="adv-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as typeof form.type })} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                  <option value="ADVANCE">Advance</option>
                  <option value="LOAN">Loan</option>
                  <option value="UNIFORM_RECOVERY">Uniform recovery</option>
                  <option value="DEDUCTION">Deduction</option>
                </select>
              </div>
              <div>
                <label htmlFor="adv-date" className="block text-xs font-medium text-slate-700">Effective date *</label>
                <input id="adv-date" type="date" required value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="adv-amount" className="block text-xs font-medium text-slate-700">Total amount (INR) *</label>
                <input id="adv-amount" type="number" step="0.01" min="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              {editing ? (
                <div>
                  <label htmlFor="adv-rem" className="block text-xs font-medium text-slate-700">Remaining balance (INR)</label>
                  <input id="adv-rem" type="number" step="0.01" min="0" value={form.remaining} onChange={(e) => setForm({ ...form, remaining: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
                </div>
              ) : (
                <div>
                  <label htmlFor="adv-emi" className="block text-xs font-medium text-slate-700">Monthly EMI (0 = full)</label>
                  <input id="adv-emi" type="number" step="0.01" min="0" value={form.monthlyEmi} onChange={(e) => setForm({ ...form, monthlyEmi: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
                </div>
              )}
              {editing && (
                <div>
                  <label htmlFor="adv-st" className="block text-xs font-medium text-slate-700">Status</label>
                  <select id="adv-st" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as typeof form.status })} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                    <option value="ACTIVE">Active</option>
                    <option value="SETTLED">Settled</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
              )}
              <div className="sm:col-span-2">
                <label htmlFor="adv-reason" className="block text-xs font-medium text-slate-700">
                  {editing ? "Reason for edit (audit log) *" : "Reason *"}
                </label>
                <input id="adv-reason" required minLength={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
                <button type="submit" className="rounded-md bg-[#0f4c5c] px-4 py-1.5 text-sm font-medium text-white">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmReasonDialog
        open={Boolean(deleteTarget)}
        title={`Delete advance: ${deleteTarget?.employeeName ?? ""}`}
        description="This permanently removes the advance or deduction and records the action in the audit log. Recalculate payroll afterward if it was not locked."
        confirmLabel="Delete advance"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
