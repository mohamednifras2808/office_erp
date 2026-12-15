"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import type { ClientDTO } from "@/server/services/clients";
import type { ClientInvoiceDTO, SalaryPaymentDTO } from "@/server/services/payments";
import { ConfirmReasonDialog } from "./ConfirmDialog";
import { formatINR } from "@/lib/money";
import { formatDateIST, todayDateInputIST } from "@/lib/dates";
import { useWorkspace } from "./AppShell";

interface SalaryPayableRow {
  id: string;
  periodMonth: string;
  employeeName: string;
  classification: string;
  siteName: string | null;
  netPay: string;
  paidAmount: string;
  pendingAmount: string;
  status: "UNPAID" | "PARTIAL" | "PAID";
  payments: SalaryPaymentDTO[];
}

export function PaymentsView({
  initialTab = "salary",
  initialStatus = "ALL",
  initialMonth = "",
  clients,
}: {
  initialTab?: string;
  initialStatus?: string;
  initialMonth?: string;
  clients: ClientDTO[];
}) {
  const { user } = useWorkspace();
  const canPay = user.role === "PAYROLL" || user.role === "APPROVER";
  const isApprover = user.role === "APPROVER";

  const [tab, setTab] = useState<"salary" | "client">(
    initialTab === "client" ? "client" : "salary"
  );
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [monthFilter, setMonthFilter] = useState(initialMonth);
  const [salaryRows, setSalaryRows] = useState<SalaryPayableRow[]>([]);
  const [invoices, setInvoices] = useState<ClientInvoiceDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Payment dialog state
  const [payModal, setPayModal] = useState<{
    kind: "salary" | "client";
    targetId: string;
    label: string;
    remaining: string;
    editPaymentId?: string;
  } | null>(null);
  const [payForm, setPayForm] = useState({
    amount: "",
    paymentDate: todayDateInputIST(),
    method: "BANK_TRANSFER" as "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE",
    reference: "",
    note: "",
    isCorrection: false,
    correctionReason: "",
    reason: "",
  });

  // Create invoice modal
  const [invModal, setInvModal] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<ClientInvoiceDTO | null>(null);
  const [invForm, setInvForm] = useState({
    clientId: clients[0]?.id ?? "",
    periodMonth: initialMonth || todayDateInputIST().slice(0, 7),
    invoiceNumber: "",
    totalAmount: "",
    dueDate: "",
    notes: "",
    reason: "",
  });

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: "salary" | "client";
    paymentId: string;
    label: string;
  } | null>(null);
  const [invoiceDeleteTarget, setInvoiceDeleteTarget] = useState<{
    id: string;
    label: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (monthFilter) qs.set("periodMonth", monthFilter);

      const [salRes, cliRes] = await Promise.all([
        fetch(`/api/payments/salary?${qs.toString()}`),
        fetch(`/api/payments/client?${qs.toString()}`),
      ]);
      const salData = await salRes.json();
      const cliData = await cliRes.json();
      if (!salRes.ok) throw new Error(salData?.error?.message ?? "Failed to load salary payments");
      if (!cliRes.ok) throw new Error(cliData?.error?.message ?? "Failed to load client collections");
      setSalaryRows(salData.items);
      setInvoices(cliData.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load payments");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, monthFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function openNewPayment(
    kind: "salary" | "client",
    targetId: string,
    label: string,
    remaining: string
  ) {
    setPayModal({ kind, targetId, label, remaining });
    setPayForm({
      amount: remaining,
      paymentDate: todayDateInputIST(),
      method: "BANK_TRANSFER",
      reference: "",
      note: "",
      isCorrection: false,
      correctionReason: "",
      reason: "",
    });
  }

  function openEditPayment(
    kind: "salary" | "client",
    targetId: string,
    label: string,
    p: { id: string; amount: string; paymentDate: string; method: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE"; reference: string | null; note: string | null }
  ) {
    setPayModal({ kind, targetId, label, remaining: p.amount, editPaymentId: p.id });
    setPayForm({
      amount: p.amount,
      paymentDate: p.paymentDate,
      method: p.method,
      reference: p.reference ?? "",
      note: p.note ?? "",
      isCorrection: false,
      correctionReason: "",
      reason: "",
    });
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payModal) return;
    setError(null);
    const isEdit = Boolean(payModal.editPaymentId);
    const baseUrl =
      payModal.kind === "salary" ? "/api/payments/salary" : "/api/payments/client";
    const url = isEdit ? `${baseUrl}/${payModal.editPaymentId}` : baseUrl;
    const method = isEdit ? "PATCH" : "POST";

    const body = isEdit
      ? {
          amount: payForm.amount,
          paymentDate: payForm.paymentDate,
          method: payForm.method,
          reference: payForm.reference || null,
          note: payForm.note || null,
          reason: payForm.reason,
        }
      : {
          ...(payModal.kind === "salary"
            ? { payrollLineId: payModal.targetId }
            : { clientInvoiceId: payModal.targetId }),
          amount: payForm.amount,
          paymentDate: payForm.paymentDate,
          method: payForm.method,
          reference: payForm.reference || null,
          note: payForm.note || null,
          isCorrection: payForm.isCorrection,
          correctionReason: payForm.isCorrection ? payForm.correctionReason : null,
          idempotencyKey: `pay-${payModal.kind}-${payModal.targetId}-${Date.now()}`,
        };

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Payment failed");
      return;
    }
    setPayModal(null);
    setFeedback(isEdit ? "Payment updated" : "Payment recorded");
    await loadAll();
  }

  async function submitInvoice(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const isEdit = Boolean(editingInvoice);
    const res = await fetch("/api/payments/client", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        isEdit
          ? { action: "UPDATE_INVOICE", invoiceId: editingInvoice?.id, ...invForm }
          : { action: "CREATE_INVOICE", ...invForm }
      ),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to create invoice");
      return;
    }
    setInvModal(false);
    setEditingInvoice(null);
    setFeedback(isEdit ? "Client receivable updated" : `Created client invoice ${data.invoice.invoiceNumber}`);
    await loadAll();
  }

  async function confirmDeleteInvoice(reason: string) {
    if (!invoiceDeleteTarget) return;
    const res = await fetch("/api/payments/client", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "DELETE_INVOICE",
        invoiceId: invoiceDeleteTarget.id,
        reason,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? "Delete failed");
    setInvoiceDeleteTarget(null);
    setFeedback("Client receivable deleted.");
    await loadAll();
  }

  function openCreateInvoice() {
    setEditingInvoice(null);
    setInvForm({
      clientId: clients[0]?.id ?? "",
      periodMonth: initialMonth || todayDateInputIST().slice(0, 7),
      invoiceNumber: "",
      totalAmount: "",
      dueDate: "",
      notes: "",
      reason: "",
    });
    setInvModal(true);
  }

  function openEditInvoice(invoice: ClientInvoiceDTO) {
    setEditingInvoice(invoice);
    setInvForm({
      clientId: invoice.clientId,
      periodMonth: invoice.periodMonth,
      invoiceNumber: invoice.invoiceNumber,
      totalAmount: invoice.totalAmount,
      dueDate: invoice.dueDate ?? "",
      notes: invoice.notes ?? "",
      reason: "",
    });
    setInvModal(true);
  }

  async function confirmDelete(reason: string) {
    if (!deleteTarget) return;
    const base =
      deleteTarget.kind === "salary" ? "/api/payments/salary" : "/api/payments/client";
    const res = await fetch(`${base}/${deleteTarget.paymentId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? "Delete failed");
    setDeleteTarget(null);
    setFeedback("Payment deleted and balances recalculated.");
    await loadAll();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Payments</h1>
          <p className="text-sm text-slate-600">
            Employee salary disbursements and client collections with dated transaction history
          </p>
        </div>

        {canPay && tab === "client" && (
          <button
            type="button"
            onClick={openCreateInvoice}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0f4c5c] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#0b3a46]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add client receivable</span>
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

      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "salary"}
            onClick={() => setTab("salary")}
            className={`rounded px-3 py-1.5 text-sm font-medium ${
              tab === "salary" ? "bg-[#0f4c5c] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Employee salary payments
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "client"}
            onClick={() => setTab("client")}
            className={`rounded px-3 py-1.5 text-sm font-medium ${
              tab === "client" ? "bg-[#0f4c5c] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Client collections
          </button>
        </div>

        <div className="flex flex-wrap gap-3">
          <div>
            <label htmlFor="pay-filter-month" className="block text-xs font-medium text-slate-700">
              Month (blank = all)
            </label>
            <input
              id="pay-filter-month"
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="mt-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="pay-filter-status" className="block text-xs font-medium text-slate-700">
              Status
            </label>
            <select
              id="pay-filter-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="ALL">All</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIAL">Partial</option>
              <option value="PAID">Paid</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Loading payment records...
        </div>
      ) : tab === "salary" ? (
        <div className="space-y-3">
          {salaryRows.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              No salary payables found. Calculate payroll first.
            </div>
          ) : (
            salaryRows.map((row) => (
              <div key={row.id} className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {row.employeeName}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        ({row.periodMonth} · {row.siteName ?? "Unassigned"})
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Total: <strong>{formatINR(row.netPay)}</strong> &middot; Paid:{" "}
                      <strong className="text-emerald-700">{formatINR(row.paidAmount)}</strong> &middot;
                      Pending: <strong className="text-amber-700">{formatINR(row.pendingAmount)}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                        row.status === "PAID"
                          ? "bg-emerald-50 text-emerald-700"
                          : row.status === "PARTIAL"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {row.status}
                    </span>
                    {canPay && (
                      <button
                        type="button"
                        onClick={() =>
                          openNewPayment("salary", row.id, row.employeeName, row.pendingAmount)
                        }
                        className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b3a46]"
                      >
                        Record payment
                      </button>
                    )}
                  </div>
                </div>

                {row.payments.length > 0 && (
                  <div className="mt-3 border-t border-slate-100 pt-2">
                    <p className="text-xs font-medium text-slate-500">Payment history</p>
                    <ul className="mt-1 space-y-1 text-xs text-slate-700">
                      {row.payments.map((p) => (
                        <li
                          key={p.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5"
                        >
                          <span>
                            <strong>{formatINR(p.amount)}</strong> on {formatDateIST(p.paymentDate)} via{" "}
                            {p.method}
                            {p.note ? ` — ${p.note}` : ""}
                            {p.isCorrection ? ` (Correction: ${p.correctionReason})` : ""}
                          </span>
                          <span className="flex items-center gap-1.5">
                            {canPay && (
                              <button
                                type="button"
                                aria-label="Edit payment"
                                onClick={() => openEditPayment("salary", row.id, row.employeeName, p)}
                                className="rounded p-1 text-slate-600 hover:bg-slate-200"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isApprover && (
                              <button
                                type="button"
                                aria-label="Delete payment"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: "salary",
                                    paymentId: p.id,
                                    label: `${row.employeeName} (${formatINR(p.amount)})`,
                                  })
                                }
                                className="rounded p-1 text-red-600 hover:bg-red-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {invoices.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              No client receivables found. Click &ldquo;Add client receivable&rdquo; to create one.
            </div>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {inv.clientName}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        ({inv.invoiceNumber} · {inv.periodMonth})
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Total: <strong>{formatINR(inv.totalAmount)}</strong> &middot; Received:{" "}
                      <strong className="text-emerald-700">{formatINR(inv.paidAmount)}</strong> &middot;
                      Pending: <strong className="text-amber-700">{formatINR(inv.pendingAmount)}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                        inv.status === "PAID"
                          ? "bg-emerald-50 text-emerald-700"
                          : inv.status === "PARTIAL"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {inv.status}
                    </span>
                    {canPay && (
                      <button
                        type="button"
                        onClick={() =>
                          openNewPayment("client", inv.id, inv.clientName, inv.pendingAmount)
                        }
                        className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b3a46]"
                      >
                        Record collection
                      </button>
                    )}
                    {canPay && (
                      <button
                        type="button"
                        aria-label={`Edit invoice ${inv.invoiceNumber}`}
                        onClick={() => openEditInvoice(inv)}
                        className="rounded p-1.5 text-slate-600 hover:bg-slate-100"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {isApprover && (
                      <button
                        type="button"
                        aria-label={`Delete invoice ${inv.invoiceNumber}`}
                        onClick={() => setInvoiceDeleteTarget({ id: inv.id, label: inv.invoiceNumber })}
                        className="rounded p-1.5 text-red-600 hover:bg-red-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {inv.payments.length > 0 && (
                  <div className="mt-3 border-t border-slate-100 pt-2">
                    <p className="text-xs font-medium text-slate-500">Collection history</p>
                    <ul className="mt-1 space-y-1 text-xs text-slate-700">
                      {inv.payments.map((p) => (
                        <li
                          key={p.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5"
                        >
                          <span>
                            <strong>{formatINR(p.amount)}</strong> on {formatDateIST(p.paymentDate)} via{" "}
                            {p.method}
                            {p.note ? ` — ${p.note}` : ""}
                            {p.isCorrection ? ` (Correction: ${p.correctionReason})` : ""}
                          </span>
                          <span className="flex items-center gap-1.5">
                            {canPay && (
                              <button
                                type="button"
                                aria-label="Edit collection"
                                onClick={() => openEditPayment("client", inv.id, inv.clientName, p)}
                                className="rounded p-1 text-slate-600 hover:bg-slate-200"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isApprover && (
                              <button
                                type="button"
                                aria-label="Delete collection"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: "client",
                                    paymentId: p.id,
                                    label: `${inv.clientName} (${formatINR(p.amount)})`,
                                  })
                                }
                                className="rounded p-1 text-red-600 hover:bg-red-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {payModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="pay-modal-title">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg">
            <h2 id="pay-modal-title" className="text-base font-semibold text-slate-900">
              {payModal.editPaymentId
                ? `Edit payment: ${payModal.label}`
                : `Record payment: ${payModal.label}`}
            </h2>
            <form onSubmit={submitPayment} className="mt-4 space-y-3">
              <div>
                <label htmlFor="p-amount" className="block text-xs font-medium text-slate-700">
                  Amount (INR) *
                </label>
                <input
                  id="p-amount"
                  type="number"
                  step="0.01"
                  required
                  value={payForm.amount}
                  onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="p-date" className="block text-xs font-medium text-slate-700">
                  Payment date *
                </label>
                <input
                  id="p-date"
                  type="date"
                  required
                  value={payForm.paymentDate}
                  onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="p-method" className="block text-xs font-medium text-slate-700">
                  Method *
                </label>
                <select
                  id="p-method"
                  value={payForm.method}
                  onChange={(e) =>
                    setPayForm({ ...payForm, method: e.target.value as typeof payForm.method })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="BANK_TRANSFER">Bank transfer (NEFT/IMPS)</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>

              <div>
                <label htmlFor="p-ref" className="block text-xs font-medium text-slate-700">
                  Reference / UTR (optional)
                </label>
                <input
                  id="p-ref"
                  type="text"
                  value={payForm.reference}
                  onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="p-note" className="block text-xs font-medium text-slate-700">
                  Note (optional)
                </label>
                <input
                  id="p-note"
                  type="text"
                  value={payForm.note}
                  onChange={(e) => setPayForm({ ...payForm, note: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              {!payModal.editPaymentId && isApprover && (
                <div className="space-y-2 rounded bg-slate-50 p-2.5">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={payForm.isCorrection}
                      onChange={(e) =>
                        setPayForm({ ...payForm, isCorrection: e.target.checked })
                      }
                    />
                    Correction / reversal entry (allows negative amount)
                  </label>
                  {payForm.isCorrection && (
                    <div>
                      <label htmlFor="p-corr-reason" className="block text-xs font-medium text-slate-700">
                        Correction reason *
                      </label>
                      <input
                        id="p-corr-reason"
                        required
                        minLength={3}
                        value={payForm.correctionReason}
                        onChange={(e) =>
                          setPayForm({ ...payForm, correctionReason: e.target.value })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                  )}
                </div>
              )}

              {payModal.editPaymentId && (
                <div>
                  <label htmlFor="p-edit-reason" className="block text-xs font-medium text-slate-700">
                    Reason for edit (audit log) *
                  </label>
                  <input
                    id="p-edit-reason"
                    required
                    minLength={3}
                    value={payForm.reason}
                    onChange={(e) => setPayForm({ ...payForm, reason: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayModal(null)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-[#0f4c5c] px-4 py-1.5 text-sm font-medium text-white"
                >
                  Save payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {invModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="inv-modal-title">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg">
            <h2 id="inv-modal-title" className="text-base font-semibold text-slate-900">
              {editingInvoice ? "Edit client receivable" : "Add client receivable"}
            </h2>
            <form onSubmit={submitInvoice} className="mt-4 space-y-3">
              <div>
                <label htmlFor="inv-client" className="block text-xs font-medium text-slate-700">Client *</label>
                <select id="inv-client" required value={invForm.clientId} onChange={(e) => setInvForm({ ...invForm, clientId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="inv-month" className="block text-xs font-medium text-slate-700">Service month *</label>
                <input id="inv-month" type="month" required value={invForm.periodMonth} onChange={(e) => setInvForm({ ...invForm, periodMonth: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="inv-number" className="block text-xs font-medium text-slate-700">Invoice number</label>
                <input id="inv-number" value={invForm.invoiceNumber} onChange={(e) => setInvForm({ ...invForm, invoiceNumber: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="inv-amt" className="block text-xs font-medium text-slate-700">Amount receivable (INR) *</label>
                <input id="inv-amt" type="number" step="0.01" min="0.01" required value={invForm.totalAmount} onChange={(e) => setInvForm({ ...invForm, totalAmount: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="inv-due" className="block text-xs font-medium text-slate-700">Due date</label>
                <input id="inv-due" type="date" value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="inv-notes" className="block text-xs font-medium text-slate-700">Notes (optional)</label>
                <input id="inv-notes" value={invForm.notes} onChange={(e) => setInvForm({ ...invForm, notes: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              {editingInvoice && (
                <div>
                  <label htmlFor="inv-reason" className="block text-xs font-medium text-slate-700">Reason for edit *</label>
                  <input id="inv-reason" required minLength={3} value={invForm.reason} onChange={(e) => setInvForm({ ...invForm, reason: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setInvModal(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
                <button type="submit" className="rounded-md bg-[#0f4c5c] px-4 py-1.5 text-sm font-medium text-white">{editingInvoice ? "Save changes" : "Create"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmReasonDialog
        open={Boolean(deleteTarget)}
        title={`Delete payment: ${deleteTarget?.label ?? ""}`}
        description="Deleting this transaction will immediately recalculate the remaining balance and status, and record the deletion in the audit log."
        confirmLabel="Delete payment"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
      <ConfirmReasonDialog
        open={Boolean(invoiceDeleteTarget)}
        title={`Delete receivable: ${invoiceDeleteTarget?.label ?? ""}`}
        description="This permanently deletes the invoice if it has no collection history. Collections must be deleted first. The action is audit logged."
        confirmLabel="Delete receivable"
        danger
        onCancel={() => setInvoiceDeleteTarget(null)}
        onConfirm={confirmDeleteInvoice}
      />
    </div>
  );
}
