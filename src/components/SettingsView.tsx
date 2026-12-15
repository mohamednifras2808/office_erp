"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Upload, CloudUpload, CheckCircle2, RotateCcw, Trash2 } from "lucide-react";
import { useWorkspace } from "./AppShell";
import { ConfirmReasonDialog } from "./ConfirmDialog";

export function SettingsView({
  sheetsConfigured,
}: {
  sheetsConfigured: boolean;
}) {
  const router = useRouter();
  const { branding, setBranding, user } = useWorkspace();
  const isApprover = user.role === "APPROVER";

  const [workspaceName, setWorkspaceName] = useState(branding.workspaceName);
  const [workspaceIcon, setWorkspaceIcon] = useState(branding.workspaceIcon);
  const [operatorName, setOperatorName] = useState(branding.operatorName);
  const [savingIdentity, setSavingIdentity] = useState(false);

  const [importJson, setImportJson] = useState("");
  const [importConfirmed, setImportConfirmed] = useState(false);
  const [importReason, setImportReason] = useState("");
  const [busyBackup, setBusyBackup] = useState(false);

  const [clearDemoOpen, setClearDemoOpen] = useState(false);
  const [sheetsRestoreOpen, setSheetsRestoreOpen] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveIdentity(e: React.FormEvent) {
    e.preventDefault();
    setSavingIdentity(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceName, workspaceIcon, operatorName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to update settings");
      setBranding({
        workspaceName: data.settings.workspaceName,
        workspaceIcon: data.settings.workspaceIcon,
        operatorName: data.settings.operatorName,
        demoMode: data.settings.demoMode,
      });
      document.title = data.settings.workspaceName;
      setFeedback("Workspace identity updated.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update settings");
    } finally {
      setSavingIdentity(false);
    }
  }

  async function handleExportJson() {
    setBusyBackup(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/backup/export");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Export failed");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cordial-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback(`Exported full JSON backup (checksum: ${data.checksum.slice(0, 12)}...).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusyBackup(false);
    }
  }

  async function handleImportJson(e: React.FormEvent) {
    e.preventDefault();
    if (!importConfirmed) {
      setError("Please check the confirmation box before importing.");
      return;
    }
    setBusyBackup(true);
    setError(null);
    setFeedback(null);
    try {
      const parsed = JSON.parse(importJson);
      const res = await fetch("/api/backup/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bundle: parsed,
          confirmed: true,
          reason: importReason || "Manual JSON backup restore",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Import failed");
      setFeedback(`Import completed cleanly (checksum ${data.checksum.slice(0, 12)}...).`);
      setImportConfirmed(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusyBackup(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportJson(text);
  }

  async function handleSheetsAction(action: "sync" | "verify") {
    setBusyBackup(true);
    setError(null);
    setFeedback(null);
    try {
      const res =
        action === "verify"
          ? await fetch("/api/backup/sheets?action=verify")
          : await fetch("/api/backup/sheets", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "sync" }),
            });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Google Sheets operation failed");
      setFeedback(
        action === "verify"
          ? `Google Sheets backup verified (checksum ${data.checksum.slice(0, 12)}...).`
          : `Synced encrypted backup to Google Sheets (checksum ${data.checksum.slice(0, 12)}...).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google Sheets operation failed");
    } finally {
      setBusyBackup(false);
    }
  }

  async function handleSheetsRestore(reason: string) {
    const res = await fetch("/api/backup/sheets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore", confirmed: true, reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? "Restore failed");
    setSheetsRestoreOpen(false);
    setFeedback(`Restored workspace from Google Sheets (checksum ${data.checksum.slice(0, 12)}...).`);
    router.refresh();
  }

  async function handleClearDemo(reason: string) {
    const res = await fetch("/api/settings/clear-demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? "Failed to clear demo data");
    setClearDemoOpen(false);
    setBranding({ ...branding, demoMode: false });
    setFeedback("Sample/demo data cleared.");
    router.refresh();
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-600">
          Workspace identity, local JSON backup, Google Sheets disaster recovery, and demo controls
        </p>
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

        <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Workspace identity</h2>
        <form onSubmit={saveIdentity} className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="set-ws-name" className="block text-xs font-medium text-slate-700">
              Workspace name
            </label>
            <input
              id="set-ws-name"
              required
              disabled={!isApprover}
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label htmlFor="set-ws-icon" className="block text-xs font-medium text-slate-700">
              Workspace icon
            </label>
            <select
              id="set-ws-icon"
              disabled={!isApprover}
              value={workspaceIcon}
              onChange={(e) => setWorkspaceIcon(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:bg-slate-50"
            >
              <option value="shield">Shield</option>
              <option value="building">Building</option>
              <option value="lock">Lock</option>
              <option value="briefcase">Briefcase</option>
              <option value="badge">Badge</option>
            </select>
          </div>

          <div>
            <label htmlFor="set-op-name" className="block text-xs font-medium text-slate-700">
              Operator display name
            </label>
            <input
              id="set-op-name"
              required
              disabled={!isApprover}
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-50"
            />
          </div>

          {isApprover && (
            <div className="sm:col-span-2 pt-1">
              <button
                type="submit"
                disabled={savingIdentity}
                className="rounded-md bg-[#0f4c5c] px-4 py-2 text-sm font-medium text-white hover:bg-[#0b3a46] disabled:opacity-50"
              >
                {savingIdentity ? "Saving..." : "Save workspace identity"}
              </button>
            </div>
          )}
        </form>
      </section>

      {isApprover && (
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Local backup (JSON)</h2>
              <p className="text-xs text-slate-500">
                Schema-validated, checksum-verified full export and transactional restore
              </p>
            </div>
            <button
              type="button"
              disabled={busyBackup}
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export JSON</span>
            </button>
          </div>

          <form onSubmit={handleImportJson} className="space-y-3 border-t border-slate-100 pt-4">
            <div>
              <label htmlFor="backup-file" className="block text-xs font-medium text-slate-700">
                Upload backup JSON file
              </label>
              <input
                id="backup-file"
                type="file"
                accept="application/json"
                onChange={handleFileUpload}
                className="mt-1 block text-xs text-slate-600"
              />
            </div>

            <div>
              <label htmlFor="backup-json-text" className="block text-xs font-medium text-slate-700">
                Or paste backup JSON payload
              </label>
              <textarea
                id="backup-json-text"
                rows={4}
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="backup-import-reason" className="block text-xs font-medium text-slate-700">
                Reason for restore
              </label>
              <input
                id="backup-import-reason"
                type="text"
                value={importReason}
                onChange={(e) => setImportReason(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={importConfirmed}
                onChange={(e) => setImportConfirmed(e.target.checked)}
              />
              I understand importing replaces current workspace data transactionally.
            </label>

            <button
              type="submit"
              disabled={busyBackup || !importJson.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Import &amp; restore JSON</span>
            </button>
          </form>
        </section>
      )}

      {isApprover && (
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Google Sheets backup</h2>
            <p className="text-xs text-slate-500">
              {sheetsConfigured
                ? "Service account configured on server. Sensitive fields (Aadhaar, bank accounts) are AES-256-GCM encrypted before upload."
                : "Not configured. Set GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY, and GOOGLE_SPREADSHEET_ID on the server."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyBackup || !sheetsConfigured}
              onClick={() => handleSheetsAction("sync")}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0f4c5c] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#0b3a46] disabled:opacity-50"
            >
              <CloudUpload className="h-4 w-4" aria-hidden="true" />
              <span>Sync to Sheets</span>
            </button>
            <button
              type="button"
              disabled={busyBackup || !sheetsConfigured}
              onClick={() => handleSheetsAction("verify")}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Verify Sheets backup</span>
            </button>
            <button
              type="button"
              disabled={busyBackup || !sheetsConfigured}
              onClick={() => setSheetsRestoreOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-600 bg-white px-3 py-1.5 text-sm font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Restore from Sheets</span>
            </button>
          </div>
        </section>
      )}

      {isApprover && branding.demoMode && (
        <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Demo controls</h2>
            <p className="text-xs text-slate-600">
              Sample data is currently active. Clear all demo records before entering live agency data.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setClearDemoOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-red-800"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Clear sample data</span>
          </button>
        </section>
      )}

      <ConfirmReasonDialog
        open={clearDemoOpen}
        title="Clear all sample data"
        description="This will remove all demo employees, clients, sites, attendance, payroll, and payment records and disable demo mode."
        confirmLabel="Clear sample data"
        danger
        onCancel={() => setClearDemoOpen(false)}
        onConfirm={handleClearDemo}
      />

      <ConfirmReasonDialog
        open={sheetsRestoreOpen}
        title="Restore from Google Sheets"
        description="This verifies the Manifest checksum and row counts, then replaces current database data inside a transaction."
        confirmLabel="Restore from Sheets"
        danger
        onCancel={() => setSheetsRestoreOpen(false)}
        onConfirm={handleSheetsRestore}
      />
    </div>
  );
}
