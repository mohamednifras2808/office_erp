"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import type { EmployeeDTO } from "@/server/services/employees";
import type { SiteDTO } from "@/server/services/clients";
import { ConfirmReasonDialog } from "./ConfirmDialog";
import { formatINR } from "@/lib/money";
import { useWorkspace } from "./AppShell";

interface FormState {
  name: string;
  phone: string;
  aadhaar: string;
  pan: string;
  classification: "GUARD" | "SUPERVISOR";
  status: "ACTIVE" | "INACTIVE" | "TERMINATED";
  siteId: string;
  salaryMode: "MONTHLY" | "DAILY";
  baseSalary: string;
  dailyRate: string;
  bankAccount: string;
  ifsc: string;
  joiningDate: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  name: "",
  phone: "",
  aadhaar: "",
  pan: "",
  classification: "GUARD",
  status: "ACTIVE",
  siteId: "",
  salaryMode: "MONTHLY",
  baseSalary: "",
  dailyRate: "",
  bankAccount: "",
  ifsc: "",
  joiningDate: "",
  notes: "",
};

export function EmployeesView({
  initialStatus = "ALL",
  sites,
}: {
  initialStatus?: string;
  sites: SiteDTO[];
}) {
  const { user } = useWorkspace();
  const canEdit = user.role === "PAYROLL" || user.role === "APPROVER";
  const canDelete = user.role === "APPROVER";

  const [items, setItems] = useState<EmployeeDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [classification, setClassification] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeDTO | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<EmployeeDTO | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        status,
        classification,
      });
      if (search.trim()) qs.set("search", search.trim());
      const res = await fetch(`/api/employees?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to load employees");
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load employees");
    } finally {
      setLoading(false);
    }
  }, [page, status, classification, search]);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(emp: EmployeeDTO) {
    setEditing(emp);
    setForm({
      name: emp.name,
      phone: emp.phone,
      aadhaar: emp.aadhaar.includes("X") ? "" : emp.aadhaar.replace(/\s+/g, ""),
      pan: emp.pan ?? "",
      classification: emp.classification,
      status: emp.status,
      siteId: emp.siteId ?? "",
      salaryMode: emp.salaryMode,
      baseSalary: emp.baseSalary,
      dailyRate: emp.dailyRate,
      bankAccount: emp.bankAccount && emp.bankAccount.includes("X") ? "" : (emp.bankAccount ?? ""),
      ifsc: emp.ifsc ?? "",
      joiningDate: emp.joiningDate ?? "",
      notes: emp.notes ?? "",
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        phone: form.phone,
        classification: form.classification,
        status: form.status,
        siteId: form.siteId || null,
        salaryMode: form.salaryMode,
        baseSalary: form.baseSalary || "0.00",
        dailyRate: form.dailyRate || "0.00",
        pan: form.pan || null,
        ifsc: form.ifsc || null,
        joiningDate: form.joiningDate || null,
        notes: form.notes || null,
      };
      if (form.aadhaar.trim()) {
        payload.aadhaar = form.aadhaar.trim();
      } else if (!editing) {
        throw new Error("Aadhaar is required when creating an employee");
      }
      if (form.bankAccount.trim()) {
        payload.bankAccount = form.bankAccount.trim();
      }

      const url = editing ? `/api/employees/${editing.id}` : "/api/employees";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const fieldMsgs = data?.error?.fieldErrors
          ? Object.values(data.error.fieldErrors).flat().join(" ")
          : "";
        throw new Error(fieldMsgs || data?.error?.message || "Failed to save employee");
      }
      setModalOpen(false);
      setFeedback(editing ? `Updated ${data.employee.name}` : `Added ${data.employee.name}`);
      await loadEmployees();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteConfirm(reason: string) {
    if (!deleting) return;
    const res = await fetch(`/api/employees/${deleting.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.message ?? "Failed to delete employee");
    }
    setDeleting(null);
    setFeedback(data.message);
    await loadEmployees();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Employees</h1>
          <p className="text-sm text-slate-600">
            Manage guards and supervisors ({total} total)
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0f4c5c] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#0b3a46]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add employee</span>
          </button>
        )}
      </div>

      {feedback && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="emp-search" className="block text-xs font-medium text-slate-700">
            Search employee ID, name, phone, or PAN
          </label>
          <div className="relative mt-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              id="emp-search"
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-sm text-slate-900"
            />
          </div>
        </div>

        <div>
          <label htmlFor="emp-status" className="block text-xs font-medium text-slate-700">
            Status
          </label>
          <select
            id="emp-status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          >
            <option value="ALL">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="TERMINATED">Terminated</option>
          </select>
        </div>

        <div>
          <label htmlFor="emp-class" className="block text-xs font-medium text-slate-700">
            Classification
          </label>
          <select
            id="emp-class"
            value={classification}
            onChange={(e) => {
              setClassification(e.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          >
            <option value="ALL">All roles</option>
            <option value="GUARD">Guard</option>
            <option value="SUPERVISOR">Supervisor</option>
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Employee ID</th>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Site</th>
                <th className="px-4 py-2.5">Phone</th>
                <th className="px-4 py-2.5">Aadhaar</th>
                <th className="px-4 py-2.5">Salary mode</th>
                <th className="px-4 py-2.5">Status</th>
                {(canEdit || canDelete) && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Loading employees...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No employees found matching your filters.
                  </td>
                </tr>
              ) : (
                items.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#0f4c5c]">{emp.employeeCode}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{emp.name}</td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {emp.classification === "GUARD" ? "Guard" : "Supervisor"}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{emp.siteName ?? "Unassigned"}</td>
                    <td className="px-4 py-2.5 text-slate-700">{emp.phone}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">{emp.aadhaar}</td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {emp.salaryMode === "MONTHLY"
                        ? `Monthly (${formatINR(emp.baseSalary)})`
                        : `Daily (${formatINR(emp.dailyRate)})`}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                          emp.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700"
                            : emp.status === "TERMINATED"
                              ? "bg-red-50 text-red-700"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {emp.status}
                      </span>
                    </td>
                    {(canEdit || canDelete) && (
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(emp)}
                            aria-label={`Edit ${emp.name}`}
                            className="mr-2 inline-flex items-center rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleting(emp)}
                            aria-label={`Delete ${emp.name}`}
                            className="inline-flex items-center rounded p-1 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600">
          <span>
            Page {page} of {totalPages} ({total} records)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="emp-modal-title"
        >
          <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white p-5 shadow-lg my-8">
            <h2 id="emp-modal-title" className="text-base font-semibold text-slate-900">
              {editing ? `Edit employee: ${editing.name}` : "Add employee"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Employee ID is generated automatically from the client and role. Name, phone,
              Aadhaar, and client site are required.
            </p>

            <form onSubmit={handleSave} className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="f-name" className="block text-xs font-medium text-slate-700">
                  Full name *
                </label>
                <input
                  id="f-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="f-phone" className="block text-xs font-medium text-slate-700">
                  Phone number *
                </label>
                <input
                  id="f-phone"
                  type="tel"
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="f-aadhaar" className="block text-xs font-medium text-slate-700">
                  Aadhaar (12 digits) {editing ? "(leave blank to keep existing)" : "*"}
                </label>
                <input
                  id="f-aadhaar"
                  type="text"
                  required={!editing}
                  value={form.aadhaar}
                  onChange={(e) => setForm({ ...form, aadhaar: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="f-pan" className="block text-xs font-medium text-slate-700">
                  PAN (optional)
                </label>
                <input
                  id="f-pan"
                  type="text"
                  value={form.pan}
                  onChange={(e) => setForm({ ...form, pan: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm uppercase"
                />
              </div>

              <div>
                <label htmlFor="f-class" className="block text-xs font-medium text-slate-700">
                  Classification
                </label>
                <select
                  id="f-class"
                  value={form.classification}
                  onChange={(e) =>
                    setForm({ ...form, classification: e.target.value as "GUARD" | "SUPERVISOR" })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="GUARD">Guard</option>
                  <option value="SUPERVISOR">Supervisor</option>
                </select>
              </div>

              <div>
                <label htmlFor="f-status" className="block text-xs font-medium text-slate-700">
                  Status
                </label>
                <select
                  id="f-status"
                  value={form.status}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      status: e.target.value as "ACTIVE" | "INACTIVE" | "TERMINATED",
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                  <option value="TERMINATED">Terminated</option>
                </select>
              </div>

              <div>
              <label htmlFor="f-site" className="block text-xs font-medium text-slate-700">
                  Assigned client site {editing ? "" : "*"}
                </label>
                <select
                  id="f-site"
                  required={!editing}
                  value={form.siteId}
                  onChange={(e) => setForm({ ...form, siteId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">{editing ? "Unassigned" : "Select a client site"}</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.clientName} — {s.name}
                    </option>
                  ))}
                </select>
                {!editing && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Example: CL-ABC123-G-001 for a guard.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="f-salmode" className="block text-xs font-medium text-slate-700">
                  Salary mode
                </label>
                <select
                  id="f-salmode"
                  value={form.salaryMode}
                  onChange={(e) =>
                    setForm({ ...form, salaryMode: e.target.value as "MONTHLY" | "DAILY" })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="DAILY">Daily</option>
                </select>
              </div>

              <div>
                <label htmlFor="f-basesal" className="block text-xs font-medium text-slate-700">
                  Monthly salary (INR)
                </label>
                <input
                  id="f-basesal"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.baseSalary}
                  onChange={(e) => setForm({ ...form, baseSalary: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="f-dailyrate" className="block text-xs font-medium text-slate-700">
                  Daily rate (INR)
                </label>
                <input
                  id="f-dailyrate"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.dailyRate}
                  onChange={(e) => setForm({ ...form, dailyRate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="f-bank" className="block text-xs font-medium text-slate-700">
                  Bank account (optional)
                </label>
                <input
                  id="f-bank"
                  type="text"
                  value={form.bankAccount}
                  onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="f-ifsc" className="block text-xs font-medium text-slate-700">
                  IFSC code (optional)
                </label>
                <input
                  id="f-ifsc"
                  type="text"
                  value={form.ifsc}
                  onChange={(e) => setForm({ ...form, ifsc: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm uppercase"
                />
              </div>

              <div>
                <label htmlFor="f-joining" className="block text-xs font-medium text-slate-700">
                  Joining date (optional)
                </label>
                <input
                  id="f-joining"
                  type="date"
                  value={form.joiningDate}
                  onChange={(e) => setForm({ ...form, joiningDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="f-notes" className="block text-xs font-medium text-slate-700">
                  Notes (optional)
                </label>
                <textarea
                  id="f-notes"
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              {formError && (
                <p role="alert" className="sm:col-span-2 text-xs text-red-600">
                  {formError}
                </p>
              )}

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-[#0f4c5c] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#0b3a46] disabled:opacity-60"
                >
                  {saving ? "Saving..." : editing ? "Save changes" : "Create employee"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmReasonDialog
        open={Boolean(deleting)}
        title={`Delete ${deleting?.name ?? "employee"}`}
        description="If this employee has linked attendance, advances, payroll, or payment records, they will be archived and marked TERMINATED to preserve accounting history. Otherwise they will be permanently deleted."
        confirmLabel="Confirm delete"
        danger
        onCancel={() => setDeleting(null)}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}
