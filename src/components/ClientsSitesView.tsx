"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import type { ClientDTO, SiteDTO } from "@/server/services/clients";
import { ConfirmReasonDialog } from "./ConfirmDialog";
import { formatINR } from "@/lib/money";
import { useWorkspace } from "./AppShell";

export function ClientsSitesView() {
  const { user } = useWorkspace();
  const canEdit = user.role === "PAYROLL" || user.role === "APPROVER";
  const canDelete = user.role === "APPROVER";

  const [tab, setTab] = useState<"clients" | "sites">("clients");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [clients, setClients] = useState<ClientDTO[]>([]);
  const [clientTotal, setClientTotal] = useState(0);
  const [sites, setSites] = useState<SiteDTO[]>([]);
  const [siteTotal, setSiteTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Client modal
  const [clientModal, setClientModal] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientDTO | null>(null);
  const [clientForm, setClientForm] = useState({
    name: "",
    contactName: "",
    contactPhone: "",
    contactEmail: "",
    address: "",
    pan: "",
    gstin: "",
    status: "ACTIVE" as "ACTIVE" | "INACTIVE",
  });

  // Site modal
  const [siteModal, setSiteModal] = useState(false);
  const [editingSite, setEditingSite] = useState<SiteDTO | null>(null);
  const [siteForm, setSiteForm] = useState({
    clientId: "",
    name: "",
    address: "",
    guardRate: "0",
    supervisorRate: "0",
    requiredGuards: "1",
    status: "ACTIVE" as "ACTIVE" | "INACTIVE",
  });

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: "client" | "site";
    id: string;
    name: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "25" });
      if (search.trim()) qs.set("search", search.trim());
      const [cRes, sRes] = await Promise.all([
        fetch(`/api/clients?${qs.toString()}`),
        fetch(`/api/sites?${qs.toString()}`),
      ]);
      const cData = await cRes.json();
      const sData = await sRes.json();
      if (!cRes.ok) throw new Error(cData?.error?.message ?? "Failed to load clients");
      if (!sRes.ok) throw new Error(sData?.error?.message ?? "Failed to load sites");
      setClients(cData.items);
      setClientTotal(cData.total);
      setSites(sData.items);
      setSiteTotal(sData.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function saveClient(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const url = editingClient ? `/api/clients/${editingClient.id}` : "/api/clients";
    const res = await fetch(url, {
      method: editingClient ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clientForm),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to save client");
      return;
    }
    setClientModal(false);
    setFeedback(editingClient ? "Client updated" : "Client created");
    await loadData();
  }

  async function saveSite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const url = editingSite ? `/api/sites/${editingSite.id}` : "/api/sites";
    const res = await fetch(url, {
      method: editingSite ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...siteForm,
        requiredGuards: Number(siteForm.requiredGuards || 1),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to save site");
      return;
    }
    setSiteModal(false);
    setFeedback(editingSite ? "Site updated" : "Site created");
    await loadData();
  }

  async function confirmDelete(reason: string) {
    if (!deleteTarget) return;
    const url =
      deleteTarget.kind === "client"
        ? `/api/clients/${deleteTarget.id}`
        : `/api/sites/${deleteTarget.id}`;
    const res = await fetch(url, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? "Delete failed");
    setDeleteTarget(null);
    setFeedback(data.message);
    await loadData();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Clients &amp; sites</h1>
          <p className="text-sm text-slate-600">
            {clientTotal} clients &middot; {siteTotal} sites
          </p>
        </div>

        {canEdit && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingClient(null);
                setClientForm({
                  name: "",
                  contactName: "",
                  contactPhone: "",
                  contactEmail: "",
                  address: "",
                  pan: "",
                  gstin: "",
                  status: "ACTIVE",
                });
                setClientModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0f4c5c] px-3 py-2 text-sm font-medium text-white hover:bg-[#0b3a46]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add client</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingSite(null);
                setSiteForm({
                  clientId: clients[0]?.id ?? "",
                  name: "",
                  address: "",
                  guardRate: "0",
                  supervisorRate: "0",
                  requiredGuards: "1",
                  status: "ACTIVE",
                });
                setSiteModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add site</span>
            </button>
          </div>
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

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "clients"}
            onClick={() => {
              setTab("clients");
              setPage(1);
            }}
            className={`rounded px-3 py-1.5 text-sm font-medium ${
              tab === "clients" ? "bg-[#0f4c5c] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Clients ({clientTotal})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "sites"}
            onClick={() => {
              setTab("sites");
              setPage(1);
            }}
            className={`rounded px-3 py-1.5 text-sm font-medium ${
              tab === "sites" ? "bg-[#0f4c5c] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Sites ({siteTotal})
          </button>
        </div>

        <div className="w-full sm:w-72">
          <label htmlFor="cs-search" className="sr-only">
            Search clients or sites
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              id="cs-search"
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              aria-label="Search clients or sites"
              className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-sm"
            />
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          {tab === "clients" ? (
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Client name</th>
                  <th className="px-4 py-2.5">Contact</th>
                  <th className="px-4 py-2.5">Phone</th>
                  <th className="px-4 py-2.5">PAN</th>
                  <th className="px-4 py-2.5">Sites</th>
                  <th className="px-4 py-2.5">Status</th>
                  {(canEdit || canDelete) && <th className="px-4 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Loading clients...
                    </td>
                  </tr>
                ) : clients.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No clients found.
                    </td>
                  </tr>
                ) : (
                  clients.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                      <td className="px-4 py-2.5 text-slate-700">{c.contactName ?? "—"}</td>
                      <td className="px-4 py-2.5 text-slate-700">{c.contactPhone ?? "—"}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{c.pan ?? "—"}</td>
                      <td className="px-4 py-2.5 text-slate-700">{c.siteCount}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                            c.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      {(canEdit || canDelete) && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Edit ${c.name}`}
                              onClick={() => {
                                setEditingClient(c);
                                setClientForm({
                                  name: c.name,
                                  contactName: c.contactName ?? "",
                                  contactPhone: c.contactPhone ?? "",
                                  contactEmail: c.contactEmail ?? "",
                                  address: c.address ?? "",
                                  pan: c.pan ?? "",
                                  gstin: c.gstin ?? "",
                                  status: c.status,
                                });
                                setClientModal(true);
                              }}
                              className="mr-2 rounded p-1 text-slate-600 hover:bg-slate-100"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              aria-label={`Delete ${c.name}`}
                              onClick={() => setDeleteTarget({ kind: "client", id: c.id, name: c.name })}
                              className="rounded p-1 text-red-600 hover:bg-red-50"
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
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Site name</th>
                  <th className="px-4 py-2.5">Client</th>
                  <th className="px-4 py-2.5">Guard rate</th>
                  <th className="px-4 py-2.5">Supervisor rate</th>
                  <th className="px-4 py-2.5">Headcount</th>
                  <th className="px-4 py-2.5">Status</th>
                  {(canEdit || canDelete) && <th className="px-4 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Loading sites...
                    </td>
                  </tr>
                ) : sites.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No sites found.
                    </td>
                  </tr>
                ) : (
                  sites.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{s.name}</td>
                      <td className="px-4 py-2.5 text-slate-700">{s.clientName}</td>
                      <td className="px-4 py-2.5 text-slate-700">{formatINR(s.guardRate)}</td>
                      <td className="px-4 py-2.5 text-slate-700">{formatINR(s.supervisorRate)}</td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {s.assignedEmployees} / {s.requiredGuards}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                            s.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      {(canEdit || canDelete) && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Edit ${s.name}`}
                              onClick={() => {
                                setEditingSite(s);
                                setSiteForm({
                                  clientId: s.clientId,
                                  name: s.name,
                                  address: s.address ?? "",
                                  guardRate: s.guardRate,
                                  supervisorRate: s.supervisorRate,
                                  requiredGuards: String(s.requiredGuards),
                                  status: s.status,
                                });
                                setSiteModal(true);
                              }}
                              className="mr-2 rounded p-1 text-slate-600 hover:bg-slate-100"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              aria-label={`Delete ${s.name}`}
                              onClick={() => setDeleteTarget({ kind: "site", id: s.id, name: s.name })}
                              className="rounded p-1 text-red-600 hover:bg-red-50"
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
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600">
          <span>Page {page}</span>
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
              disabled={
                tab === "clients" ? page * 25 >= clientTotal : page * 25 >= siteTotal
              }
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {clientModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="client-modal-title">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-5 shadow-lg">
            <h2 id="client-modal-title" className="text-base font-semibold text-slate-900">
              {editingClient ? "Edit client" : "Add client"}
            </h2>
            <form onSubmit={saveClient} className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="c-name" className="block text-xs font-medium text-slate-700">Client name *</label>
                <input id="c-name" required value={clientForm.name} onChange={(e) => setClientForm({ ...clientForm, name: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="c-cname" className="block text-xs font-medium text-slate-700">Contact person</label>
                <input id="c-cname" value={clientForm.contactName} onChange={(e) => setClientForm({ ...clientForm, contactName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="c-cphone" className="block text-xs font-medium text-slate-700">Contact phone</label>
                <input id="c-cphone" value={clientForm.contactPhone} onChange={(e) => setClientForm({ ...clientForm, contactPhone: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="c-pan" className="block text-xs font-medium text-slate-700">PAN (optional)</label>
                <input id="c-pan" value={clientForm.pan} onChange={(e) => setClientForm({ ...clientForm, pan: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm uppercase" />
              </div>
              <div>
                <label htmlFor="c-status" className="block text-xs font-medium text-slate-700">Status</label>
                <select id="c-status" value={clientForm.status} onChange={(e) => setClientForm({ ...clientForm, status: e.target.value as "ACTIVE" | "INACTIVE" })} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setClientModal(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
                <button type="submit" className="rounded-md bg-[#0f4c5c] px-4 py-1.5 text-sm font-medium text-white">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {siteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="site-modal-title">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-5 shadow-lg">
            <h2 id="site-modal-title" className="text-base font-semibold text-slate-900">
              {editingSite ? "Edit site" : "Add site"}
            </h2>
            <form onSubmit={saveSite} className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="s-client" className="block text-xs font-medium text-slate-700">Client *</label>
                <select id="s-client" required value={siteForm.clientId} onChange={(e) => setSiteForm({ ...siteForm, clientId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                  <option value="">Select client</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="s-name" className="block text-xs font-medium text-slate-700">Site name *</label>
                <input id="s-name" required value={siteForm.name} onChange={(e) => setSiteForm({ ...siteForm, name: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="s-grate" className="block text-xs font-medium text-slate-700">Guard contract rate (INR)</label>
                <input id="s-grate" type="number" step="0.01" min="0" value={siteForm.guardRate} onChange={(e) => setSiteForm({ ...siteForm, guardRate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="s-srate" className="block text-xs font-medium text-slate-700">Supervisor contract rate (INR)</label>
                <input id="s-srate" type="number" step="0.01" min="0" value={siteForm.supervisorRate} onChange={(e) => setSiteForm({ ...siteForm, supervisorRate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="s-req" className="block text-xs font-medium text-slate-700">Required guards</label>
                <input id="s-req" type="number" min="0" value={siteForm.requiredGuards} onChange={(e) => setSiteForm({ ...siteForm, requiredGuards: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
              <div>
                <label htmlFor="s-status" className="block text-xs font-medium text-slate-700">Status</label>
                <select id="s-status" value={siteForm.status} onChange={(e) => setSiteForm({ ...siteForm, status: e.target.value as "ACTIVE" | "INACTIVE" })} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSiteModal(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
                <button type="submit" className="rounded-md bg-[#0f4c5c] px-4 py-1.5 text-sm font-medium text-white">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmReasonDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.name ?? ""}`}
        description="Deleting will archive the record if historical invoices or attendance exist, or permanently remove it if unused."
        confirmLabel="Confirm delete"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
