"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Save } from "lucide-react";
import type { SiteDTO } from "@/server/services/clients";
import type { AttendanceGridRow } from "@/server/services/attendance";

export function AttendanceView({
  initialMonth,
  sites,
}: {
  initialMonth: string;
  sites: SiteDTO[];
}) {
  const [periodMonth, setPeriodMonth] = useState(initialMonth);
  const [siteId, setSiteId] = useState(sites[0]?.id ?? "");
  const [rows, setRows] = useState<AttendanceGridRow[]>([]);
  const [maxDays, setMaxDays] = useState(30);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadGrid = useCallback(async () => {
    if (!siteId) return;
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const qs = new URLSearchParams({ periodMonth, siteId });
      const res = await fetch(`/api/attendance?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to load attendance");
      setRows(data.rows);
      setMaxDays(data.maxDays);
      setDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load attendance");
    } finally {
      setLoading(false);
    }
  }, [periodMonth, siteId]);

  useEffect(() => {
    loadGrid();
  }, [loadGrid]);

  function updateRow(employeeId: string, field: keyof AttendanceGridRow, value: number | string) {
    setRows((prev) =>
      prev.map((r) => (r.employeeId === employeeId ? { ...r, [field]: value } : r))
    );
    setDirty(true);
    setFeedback(null);
  }

  async function handleSave() {
    if (!siteId || rows.length === 0) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodMonth,
          siteId,
          rows: rows.map((r) => ({
            employeeId: r.employeeId,
            siteId,
            presentDays: Number(r.presentDays),
            weeklyOffs: Number(r.weeklyOffs),
            extraDuties: Number(r.extraDuties),
            overtimeHours: Number(r.overtimeHours),
            notes: r.notes || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to save attendance");
      setDirty(false);
      setFeedback(`Saved ${data.savedCount} attendance row(s) for ${periodMonth}.`);
      await loadGrid();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save attendance");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Attendance</h1>
          <p className="text-sm text-slate-600">
            Site attendance grid (max {maxDays} days for {periodMonth})
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`text-xs font-medium ${
              dirty ? "text-amber-700" : "text-slate-500"
            }`}
          >
            {dirty ? "Unsaved changes" : "All changes saved"}
          </span>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0f4c5c] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#0b3a46] disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? "Saving..." : "Save attendance"}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-end">
        <div>
          <label htmlFor="att-month" className="block text-xs font-medium text-slate-700">
            Month
          </label>
          <input
            id="att-month"
            type="month"
            value={periodMonth}
            onChange={(e) => setPeriodMonth(e.target.value)}
            className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
        </div>

        <div className="flex-1">
          <label htmlFor="att-site" className="block text-xs font-medium text-slate-700">
            Site
          </label>
          <select
            id="att-site"
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            {sites.length === 0 && <option value="">No sites configured</option>}
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.clientName} — {s.name}
              </option>
            ))}
          </select>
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

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Present days</th>
                <th className="px-4 py-2.5">Weekly offs</th>
                <th className="px-4 py-2.5">Extra duties</th>
                <th className="px-4 py-2.5">OT hours</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Loading attendance grid...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No active employees assigned to this site. Assign employees in Employees first.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.employeeId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-medium text-slate-900">{r.employeeName}</td>
                    <td className="px-4 py-2 text-slate-600">
                      {r.classification === "GUARD" ? "Guard" : "Supervisor"}
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0}
                        max={maxDays}
                        step="0.5"
                        aria-label={`Present days for ${r.employeeName}`}
                        value={r.presentDays}
                        onChange={(e) =>
                          updateRow(r.employeeId, "presentDays", Number(e.target.value))
                        }
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0}
                        max={10}
                        step="0.5"
                        aria-label={`Weekly offs for ${r.employeeName}`}
                        value={r.weeklyOffs}
                        onChange={(e) =>
                          updateRow(r.employeeId, "weeklyOffs", Number(e.target.value))
                        }
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0}
                        max={31}
                        step="0.5"
                        aria-label={`Extra duties for ${r.employeeName}`}
                        value={r.extraDuties}
                        onChange={(e) =>
                          updateRow(r.employeeId, "extraDuties", Number(e.target.value))
                        }
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0}
                        max={300}
                        step="0.5"
                        aria-label={`Overtime hours for ${r.employeeName}`}
                        value={r.overtimeHours}
                        onChange={(e) =>
                          updateRow(r.employeeId, "overtimeHours", Number(e.target.value))
                        }
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-4 py-2">
                      {r.isMissing ? (
                        <span className="inline-flex rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                          Missing entry
                        </span>
                      ) : (
                        <span className="inline-flex rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                          Recorded
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
