import { getDb, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";

export interface WorkspaceSettingsRow {
  id: string;
  workspaceName: string;
  workspaceIcon: string;
  operatorName: string;
  demoMode: boolean;
  updatedAt: string | Date;
}

export async function getWorkspaceSettings(): Promise<WorkspaceSettingsRow> {
  const db = await getDb();
  const res = await db.query<WorkspaceSettingsRow & Record<string, unknown>>(
    `SELECT "id", "workspaceName", "workspaceIcon", "operatorName", "demoMode", "updatedAt"
     FROM "WorkspaceSettings"
     WHERE "id" = 'default'`
  );
  if (res.rows[0]) {
    return res.rows[0];
  }
  await db.query(
    `INSERT INTO "WorkspaceSettings" ("id", "workspaceName", "workspaceIcon", "operatorName", "demoMode", "updatedAt")
     VALUES ('default', 'Cordial Security Management & Services', 'shield', 'Operations Desk', false, NOW())
     ON CONFLICT ("id") DO NOTHING`
  );
  return {
    id: "default",
    workspaceName: "Cordial Security Management & Services",
    workspaceIcon: "shield",
    operatorName: "Operations Desk",
    demoMode: false,
    updatedAt: new Date().toISOString(),
  };
}

export async function updateWorkspaceSettings(
  input: { workspaceName: string; workspaceIcon: string; operatorName: string },
  actor: AuthUser,
  ipAddress?: string | null
): Promise<WorkspaceSettingsRow> {
  return withTransaction(async (tx) => {
    const beforeRes = await tx.query<WorkspaceSettingsRow & Record<string, unknown>>(
      `SELECT "id", "workspaceName", "workspaceIcon", "operatorName", "demoMode", "updatedAt"
       FROM "WorkspaceSettings" WHERE "id" = 'default'`
    );
    const before = beforeRes.rows[0] ?? null;

    const res = await tx.query<WorkspaceSettingsRow & Record<string, unknown>>(
      `INSERT INTO "WorkspaceSettings" ("id", "workspaceName", "workspaceIcon", "operatorName", "demoMode", "updatedAt", "updatedById")
       VALUES ('default', $1, $2, $3, false, NOW(), $4)
       ON CONFLICT ("id") DO UPDATE SET
         "workspaceName" = EXCLUDED."workspaceName",
         "workspaceIcon" = EXCLUDED."workspaceIcon",
         "operatorName" = EXCLUDED."operatorName",
         "updatedAt" = NOW(),
         "updatedById" = EXCLUDED."updatedById"
       RETURNING "id", "workspaceName", "workspaceIcon", "operatorName", "demoMode", "updatedAt"`,
      [input.workspaceName, input.workspaceIcon, input.operatorName, actor.id]
    );
    const after = res.rows[0]!;

    await recordAuditEvent(tx, {
      entityType: "WorkspaceSettings",
      entityId: "default",
      action: "UPDATE",
      reason: "Workspace identity updated from Settings",
      beforeJson: before,
      afterJson: after,
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return after;
  });
}

export async function clearDemoData(
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
): Promise<{ deletedCounts: Record<string, number> }> {
  return withTransaction(async (tx) => {
    const settingsRes = await tx.query<{ demoMode: boolean }>(
      `SELECT "demoMode" FROM "WorkspaceSettings" WHERE "id" = 'default'`
    );
    if (!settingsRes.rows[0]?.demoMode) {
      throw new AppError(
        "CONFLICT",
        "Demo mode is not active. Sample data can only be cleared when demo mode is enabled.",
        409
      );
    }

    const tablesInOrder = [
      "PaymentAdjustment",
      "SalaryPayment",
      "ClientPayment",
      "PayrollLine",
      "PayrollRun",
      "ClientInvoice",
      "Advance",
      "AttendanceEntry",
      "Employee",
      "Site",
      "Client",
    ];

    const deletedCounts: Record<string, number> = {};
    for (const table of tablesInOrder) {
      const del = await tx.query(`DELETE FROM "${table}" WHERE "isDemo" = true`);
      deletedCounts[table] = del.rowCount;
    }

    await tx.query(
      `UPDATE "WorkspaceSettings" SET "demoMode" = false, "updatedAt" = NOW(), "updatedById" = $1 WHERE "id" = 'default'`,
      [actor.id]
    );

    await recordAuditEvent(tx, {
      entityType: "WorkspaceSettings",
      entityId: "default",
      action: "CLEAR_DEMO_DATA",
      reason,
      beforeJson: { demoMode: true },
      afterJson: { demoMode: false, deletedCounts },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { deletedCounts };
  });
}
