import { getDb, newId, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";
import { daysInMonth } from "@/lib/dates";

export interface AttendanceGridRow {
  employeeId: string;
  employeeName: string;
  classification: "GUARD" | "SUPERVISOR";
  siteId: string;
  periodMonth: string;
  entryId: string | null;
  presentDays: number;
  weeklyOffs: number;
  extraDuties: number;
  overtimeHours: number;
  notes: string | null;
  isMissing: boolean;
  updatedAt: string | null;
}

export async function getAttendanceGrid(params: {
  periodMonth: string;
  siteId: string;
}): Promise<{ rows: AttendanceGridRow[]; maxDays: number }> {
  const db = await getDb();
  const maxDays = daysInMonth(params.periodMonth);

  const siteRes = await db.query<{ id: string }>(
    `SELECT "id" FROM "Site" WHERE "id" = $1 AND "deletedAt" IS NULL`,
    [params.siteId]
  );
  if (!siteRes.rows[0]) {
    throw new AppError("NOT_FOUND", "Site not found", 404);
  }

  // Include active employees assigned to this site OR anyone who already has an entry at this site for this month
  const res = await db.query<{
    employeeId: string;
    employeeName: string;
    classification: "GUARD" | "SUPERVISOR";
    entryId: string | null;
    presentDays: string | null;
    weeklyOffs: string | null;
    extraDuties: string | null;
    overtimeHours: string | null;
    notes: string | null;
    updatedAt: string | Date | null;
  }>(
    `SELECT e."id" AS "employeeId", e."name" AS "employeeName", e."classification",
            a."id" AS "entryId", a."presentDays", a."weeklyOffs", a."extraDuties",
            a."overtimeHours", a."notes", a."updatedAt"
     FROM "Employee" e
     LEFT JOIN "AttendanceEntry" a
       ON a."employeeId" = e."id" AND a."siteId" = $1 AND a."periodMonth" = $2
     WHERE e."deletedAt" IS NULL
       AND ( (e."siteId" = $1 AND e."status" = 'ACTIVE') OR a."id" IS NOT NULL )
     ORDER BY e."name" ASC`,
    [params.siteId, params.periodMonth]
  );

  const rows: AttendanceGridRow[] = res.rows.map((r) => ({
    employeeId: r.employeeId,
    employeeName: r.employeeName,
    classification: r.classification,
    siteId: params.siteId,
    periodMonth: params.periodMonth,
    entryId: r.entryId,
    presentDays: r.presentDays !== null ? Number(r.presentDays) : 0,
    weeklyOffs: r.weeklyOffs !== null ? Number(r.weeklyOffs) : 0,
    extraDuties: r.extraDuties !== null ? Number(r.extraDuties) : 0,
    overtimeHours: r.overtimeHours !== null ? Number(r.overtimeHours) : 0,
    notes: r.notes ?? null,
    isMissing: r.entryId === null,
    updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
  }));

  return { rows, maxDays };
}

export async function saveAttendanceGrid(
  input: {
    periodMonth: string;
    siteId: string;
    rows: Array<{
      employeeId: string;
      siteId: string;
      presentDays: number;
      weeklyOffs: number;
      extraDuties: number;
      overtimeHours: number;
      notes?: string | null;
    }>;
  },
  actor: AuthUser,
  ipAddress?: string | null
): Promise<{ savedCount: number }> {
  const maxDays = daysInMonth(input.periodMonth);

  // Prevent duplicate employee rows in payload
  const seen = new Set<string>();
  for (const row of input.rows) {
    if (row.siteId !== input.siteId) {
      throw new AppError("VALIDATION_ERROR", "Cross-site row mismatch in attendance payload", 400);
    }
    if (seen.has(row.employeeId)) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Duplicate attendance row for employee ${row.employeeId}`,
        400
      );
    }
    seen.add(row.employeeId);

    if (row.presentDays + row.weeklyOffs > maxDays) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Present days + weekly offs cannot exceed ${maxDays} days for ${input.periodMonth}`,
        400
      );
    }
  }

  return withTransaction(async (tx) => {
    // Check if payroll for this month is LOCKED
    const lockedRun = await tx.query<{ id: string }>(
      `SELECT "id" FROM "PayrollRun" WHERE "periodMonth" = $1 AND "status" = 'LOCKED' LIMIT 1`,
      [input.periodMonth]
    );
    if (lockedRun.rows[0]) {
      throw new AppError(
        "CONFLICT",
        `Payroll for ${input.periodMonth} is locked. Reopen payroll before editing attendance.`,
        409
      );
    }

    // Validate cross-site assignments: ensure total presentDays across ALL sites for this month <= maxDays
    for (const row of input.rows) {
      const otherSitesRes = await tx.query<{ otherDays: string }>(
        `SELECT COALESCE(SUM("presentDays"), 0)::text AS "otherDays"
         FROM "AttendanceEntry"
         WHERE "employeeId" = $1 AND "periodMonth" = $2 AND "siteId" <> $3`,
        [row.employeeId, input.periodMonth, input.siteId]
      );
      const otherDays = Number(otherSitesRes.rows[0]?.otherDays ?? 0);
      if (otherDays + row.presentDays > maxDays) {
        throw new AppError(
          "VALIDATION_ERROR",
          `Cross-site attendance exceeds ${maxDays} days for employee ${row.employeeId} (other sites: ${otherDays}, this site: ${row.presentDays})`,
          400
        );
      }

      await tx.query(
        `INSERT INTO "AttendanceEntry" (
          "id", "employeeId", "siteId", "periodMonth", "presentDays",
          "weeklyOffs", "extraDuties", "overtimeHours", "notes", "actorId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
        ON CONFLICT ("employeeId", "siteId", "periodMonth") DO UPDATE SET
          "presentDays" = EXCLUDED."presentDays",
          "weeklyOffs" = EXCLUDED."weeklyOffs",
          "extraDuties" = EXCLUDED."extraDuties",
          "overtimeHours" = EXCLUDED."overtimeHours",
          "notes" = EXCLUDED."notes",
          "actorId" = EXCLUDED."actorId",
          "updatedAt" = NOW()`,
        [
          newId(),
          row.employeeId,
          input.siteId,
          input.periodMonth,
          row.presentDays.toFixed(2),
          row.weeklyOffs.toFixed(2),
          row.extraDuties.toFixed(2),
          row.overtimeHours.toFixed(2),
          row.notes ?? null,
          actor.id,
        ]
      );
    }

    await recordAuditEvent(tx, {
      entityType: "AttendanceEntry",
      entityId: `${input.periodMonth}:${input.siteId}`,
      action: "BATCH_SAVE",
      reason: `Saved ${input.rows.length} attendance rows for ${input.periodMonth}`,
      afterJson: { periodMonth: input.periodMonth, siteId: input.siteId, count: input.rows.length },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { savedCount: input.rows.length };
  });
}
