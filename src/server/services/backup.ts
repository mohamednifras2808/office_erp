import crypto from "crypto";
import { z } from "zod";
import { google } from "googleapis";
import { getDb, newId, withTransaction } from "../db/client";
import { recordAuditEvent } from "../audit";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";

export const BACKUP_SCHEMA_VERSION = "1.0.0";

export const GOOGLE_SHEETS_TABS = [
  "Manifest",
  "WorkspaceSettings",
  "Clients",
  "Sites",
  "Employees",
  "AttendanceEntries",
  "Advances",
  "PayrollRuns",
  "PayrollLines",
  "ClientInvoices",
  "SalaryPayments",
  "ClientPayments",
  "PaymentAdjustments",
] as const;

export const backupDataSchema = z.object({
  workspaceSettings: z.object({
    id: z.string(),
    workspaceName: z.string(),
    workspaceIcon: z.string(),
    operatorName: z.string(),
    demoMode: z.boolean(),
  }),
  clients: z.array(z.record(z.string(), z.unknown())),
  sites: z.array(z.record(z.string(), z.unknown())),
  employees: z.array(z.record(z.string(), z.unknown())),
  attendanceEntries: z.array(z.record(z.string(), z.unknown())),
  advances: z.array(z.record(z.string(), z.unknown())),
  payrollRuns: z.array(z.record(z.string(), z.unknown())),
  payrollLines: z.array(z.record(z.string(), z.unknown())),
  clientInvoices: z.array(z.record(z.string(), z.unknown())),
  salaryPayments: z.array(z.record(z.string(), z.unknown())),
  clientPayments: z.array(z.record(z.string(), z.unknown())),
  paymentAdjustments: z.array(z.record(z.string(), z.unknown())),
  auditEvents: z.array(z.record(z.string(), z.unknown())).optional().default([]),
});

export const backupBundleSchema = z.object({
  version: z.literal(1),
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  createdAt: z.string(),
  rowCounts: z.record(z.string(), z.number().int().nonnegative()),
  checksum: z.string().min(64),
  data: backupDataSchema,
});

export type BackupBundle = z.infer<typeof backupBundleSchema>;

export function computeBundleChecksum(data: z.infer<typeof backupDataSchema>): string {
  const canonical = JSON.stringify(data);
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function computeRowCounts(data: z.infer<typeof backupDataSchema>): Record<string, number> {
  return {
    clients: data.clients.length,
    sites: data.sites.length,
    employees: data.employees.length,
    attendanceEntries: data.attendanceEntries.length,
    advances: data.advances.length,
    payrollRuns: data.payrollRuns.length,
    payrollLines: data.payrollLines.length,
    clientInvoices: data.clientInvoices.length,
    salaryPayments: data.salaryPayments.length,
    clientPayments: data.clientPayments.length,
    paymentAdjustments: data.paymentAdjustments.length,
    auditEvents: data.auditEvents.length,
  };
}

export async function exportFullJsonBackup(
  actor: AuthUser,
  ipAddress?: string | null
): Promise<BackupBundle> {
  const db = await getDb();

  const [
    wsRes,
    clientsRes,
    sitesRes,
    empRes,
    attRes,
    advRes,
    prRes,
    plRes,
    ciRes,
    spRes,
    cpRes,
    paRes,
    auditRes,
  ] = await Promise.all([
    db.query<Record<string, unknown>>(`SELECT * FROM "WorkspaceSettings" WHERE "id" = 'default'`),
    db.query<Record<string, unknown>>(`SELECT * FROM "Client" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "Site" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "Employee" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "AttendanceEntry" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "Advance" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "PayrollRun" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "PayrollLine" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "ClientInvoice" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "SalaryPayment" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "ClientPayment" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "PaymentAdjustment" ORDER BY "id"`),
    db.query<Record<string, unknown>>(`SELECT * FROM "AuditEvent" ORDER BY "createdAt" ASC`),
  ]);

  const ws = wsRes.rows[0] ?? {
    id: "default",
    workspaceName: "Cordial Security Management & Services",
    workspaceIcon: "shield",
    operatorName: "Operations Desk",
    demoMode: false,
  };

  const data = {
    workspaceSettings: {
      id: String(ws.id),
      workspaceName: String(ws.workspaceName),
      workspaceIcon: String(ws.workspaceIcon),
      operatorName: String(ws.operatorName),
      demoMode: Boolean(ws.demoMode),
    },
    clients: clientsRes.rows,
    sites: sitesRes.rows,
    employees: empRes.rows,
    attendanceEntries: attRes.rows,
    advances: advRes.rows,
    payrollRuns: prRes.rows,
    payrollLines: plRes.rows,
    clientInvoices: ciRes.rows,
    salaryPayments: spRes.rows,
    clientPayments: cpRes.rows,
    paymentAdjustments: paRes.rows,
    auditEvents: auditRes.rows,
  };

  const rowCounts = computeRowCounts(data);
  const checksum = computeBundleChecksum(data);

  await db.query(
    `INSERT INTO "BackupManifest" ("id", "kind", "schemaVersion", "checksum", "rowCountsJson", "status", "actorId", "note", "createdAt")
     VALUES ($1, 'JSON_EXPORT'::"BackupKind", $2, $3, $4::jsonb, 'SUCCESS', $5, 'Full JSON export', NOW())`,
    [newId(), BACKUP_SCHEMA_VERSION, checksum, JSON.stringify(rowCounts), actor.id]
  );

  await recordAuditEvent(db, {
    entityType: "BackupManifest",
    entityId: checksum,
    action: "JSON_EXPORT",
    reason: "Full workspace JSON export",
    afterJson: { rowCounts, checksum },
    actorId: actor.id,
    actorName: actor.operatorName,
    ipAddress,
  });

  return {
    version: 1,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    rowCounts,
    checksum,
    data,
  };
}

function validateAndVerifyBundle(rawBundle: unknown): BackupBundle {
  const parsed = backupBundleSchema.safeParse(rawBundle);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Backup JSON schema validation failed", 400, {
      bundle: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    });
  }
  const bundle = parsed.data;
  const expectedChecksum = computeBundleChecksum(bundle.data);
  if (bundle.checksum !== expectedChecksum) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Backup checksum mismatch. File may be corrupted or modified.",
      400
    );
  }
  const expectedCounts = computeRowCounts(bundle.data);
  for (const [k, v] of Object.entries(expectedCounts)) {
    if (bundle.rowCounts[k] !== v) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Row count mismatch for ${k}: expected ${bundle.rowCounts[k]}, got ${v}`,
        400
      );
    }
  }
  return bundle;
}

async function applyRestoreInTransaction(
  bundle: BackupBundle,
  actor: AuthUser,
  kind: "JSON_IMPORT" | "GOOGLE_SHEETS_RESTORE",
  reason: string,
  ipAddress?: string | null
) {
  return withTransaction(async (tx) => {
    // Delete in reverse foreign-key order
    const clearOrder = [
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
    for (const table of clearOrder) {
      await tx.query(`DELETE FROM "${table}"`);
    }

    const ws = bundle.data.workspaceSettings;
    await tx.query(
      `INSERT INTO "WorkspaceSettings" ("id", "workspaceName", "workspaceIcon", "operatorName", "demoMode", "updatedAt", "updatedById")
       VALUES ('default', $1, $2, $3, $4, NOW(), $5)
       ON CONFLICT ("id") DO UPDATE SET
         "workspaceName" = EXCLUDED."workspaceName",
         "workspaceIcon" = EXCLUDED."workspaceIcon",
         "operatorName" = EXCLUDED."operatorName",
         "demoMode" = EXCLUDED."demoMode",
         "updatedAt" = NOW(),
         "updatedById" = EXCLUDED."updatedById"`,
      [ws.workspaceName, ws.workspaceIcon, ws.operatorName, ws.demoMode, actor.id]
    );

    for (const c of bundle.data.clients) {
      await tx.query(
        `INSERT INTO "Client" ("id", "name", "contactName", "contactPhone", "contactEmail", "address", "pan", "gstin", "status", "isDemo", "deletedAt", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::"EntityStatus",$10,$11,$12,$13)`,
        [
          c.id, c.name, c.contactName ?? null, c.contactPhone ?? null, c.contactEmail ?? null,
          c.address ?? null, c.pan ?? null, c.gstin ?? null, c.status ?? "ACTIVE",
          Boolean(c.isDemo), c.deletedAt ?? null, c.createdAt ?? new Date().toISOString(), c.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const s of bundle.data.sites) {
      await tx.query(
        `INSERT INTO "Site" ("id", "clientId", "name", "address", "guardRate", "supervisorRate", "requiredGuards", "status", "isDemo", "deletedAt", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::"EntityStatus",$9,$10,$11,$12)`,
        [
          s.id, s.clientId, s.name, s.address ?? null, s.guardRate ?? "0.00", s.supervisorRate ?? "0.00",
          Number(s.requiredGuards ?? 1), s.status ?? "ACTIVE", Boolean(s.isDemo),
          s.deletedAt ?? null, s.createdAt ?? new Date().toISOString(), s.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const e of bundle.data.employees) {
      await tx.query(
        `INSERT INTO "Employee" ("id", "name", "phone", "aadhaar", "pan", "classification", "status", "siteId", "salaryMode", "baseSalary", "dailyRate", "bankAccount", "ifsc", "joiningDate", "terminationDate", "terminationNote", "notes", "isDemo", "deletedAt", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6::"EmployeeClassification",$7::"EmployeeStatus",$8,$9::"SalaryMode",$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [
          e.id, e.name, e.phone, e.aadhaar, e.pan ?? null, e.classification ?? "GUARD", e.status ?? "ACTIVE",
          e.siteId ?? null, e.salaryMode ?? "MONTHLY", e.baseSalary ?? "0.00", e.dailyRate ?? "0.00",
          e.bankAccount ?? null, e.ifsc ?? null, e.joiningDate ?? null, e.terminationDate ?? null,
          e.terminationNote ?? null, e.notes ?? null, Boolean(e.isDemo), e.deletedAt ?? null,
          e.createdAt ?? new Date().toISOString(), e.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const a of bundle.data.attendanceEntries) {
      await tx.query(
        `INSERT INTO "AttendanceEntry" ("id", "employeeId", "siteId", "periodMonth", "presentDays", "weeklyOffs", "extraDuties", "overtimeHours", "notes", "actorId", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          a.id, a.employeeId, a.siteId, a.periodMonth, a.presentDays ?? 0, a.weeklyOffs ?? 0,
          a.extraDuties ?? 0, a.overtimeHours ?? 0, a.notes ?? null, a.actorId ?? null,
          Boolean(a.isDemo), a.createdAt ?? new Date().toISOString(), a.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const adv of bundle.data.advances) {
      await tx.query(
        `INSERT INTO "Advance" ("id", "employeeId", "type", "amount", "remaining", "monthlyEmi", "effectiveDate", "status", "reason", "notes", "actorId", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2,$3::"AdvanceType",$4,$5,$6,$7,$8::"AdvanceStatus",$9,$10,$11,$12,$13,$14)`,
        [
          adv.id, adv.employeeId, adv.type ?? "ADVANCE", adv.amount, adv.remaining, adv.monthlyEmi ?? "0.00",
          adv.effectiveDate, adv.status ?? "ACTIVE", adv.reason, adv.notes ?? null, adv.actorId ?? null,
          Boolean(adv.isDemo), adv.createdAt ?? new Date().toISOString(), adv.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const pr of bundle.data.payrollRuns) {
      await tx.query(
        `INSERT INTO "PayrollRun" ("id", "periodMonth", "version", "status", "grossTotal", "deductionTotal", "netTotal", "lockedAt", "lockedById", "reopenedAt", "reopenedById", "reopenReason", "idempotencyKey", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4::"PayrollRunStatus",$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          pr.id, pr.periodMonth, Number(pr.version ?? 1), pr.status ?? "DRAFT", pr.grossTotal ?? "0.00",
          pr.deductionTotal ?? "0.00", pr.netTotal ?? "0.00", pr.lockedAt ?? null, pr.lockedById ?? null,
          pr.reopenedAt ?? null, pr.reopenedById ?? null, pr.reopenReason ?? null, pr.idempotencyKey ?? null,
          Boolean(pr.isDemo), pr.createdAt ?? new Date().toISOString(), pr.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const pl of bundle.data.payrollLines) {
      await tx.query(
        `INSERT INTO "PayrollLine" ("id", "payrollRunId", "employeeId", "siteId", "presentDays", "weeklyOffs", "extraDuties", "overtimeHours", "basicPay", "extraPay", "overtimePay", "grossPay", "advanceDeduction", "otherDeduction", "netPay", "paidAmount", "status", "exceptions", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::"PaymentStatus",$18,$19,$20,$21)`,
        [
          pl.id, pl.payrollRunId, pl.employeeId, pl.siteId ?? null, pl.presentDays ?? 0, pl.weeklyOffs ?? 0,
          pl.extraDuties ?? 0, pl.overtimeHours ?? 0, pl.basicPay ?? "0.00", pl.extraPay ?? "0.00",
          pl.overtimePay ?? "0.00", pl.grossPay ?? "0.00", pl.advanceDeduction ?? "0.00",
          pl.otherDeduction ?? "0.00", pl.netPay ?? "0.00", pl.paidAmount ?? "0.00",
          pl.status ?? "UNPAID", pl.exceptions ?? null, Boolean(pl.isDemo),
          pl.createdAt ?? new Date().toISOString(), pl.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const ci of bundle.data.clientInvoices) {
      await tx.query(
        `INSERT INTO "ClientInvoice" ("id", "clientId", "siteId", "periodMonth", "invoiceNumber", "totalAmount", "paidAmount", "status", "dueDate", "notes", "actorId", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::"PaymentStatus",$9,$10,$11,$12,$13,$14)`,
        [
          ci.id, ci.clientId, ci.siteId ?? null, ci.periodMonth, ci.invoiceNumber, ci.totalAmount,
          ci.paidAmount ?? "0.00", ci.status ?? "UNPAID", ci.dueDate ?? null, ci.notes ?? null,
          ci.actorId ?? null, Boolean(ci.isDemo), ci.createdAt ?? new Date().toISOString(), ci.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const sp of bundle.data.salaryPayments) {
      await tx.query(
        `INSERT INTO "SalaryPayment" ("id", "payrollLineId", "employeeId", "periodMonth", "amount", "paymentDate", "method", "reference", "note", "isCorrection", "parentPaymentId", "correctionReason", "actorId", "idempotencyKey", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7::"PaymentMethod",$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          sp.id, sp.payrollLineId, sp.employeeId, sp.periodMonth, sp.amount, sp.paymentDate,
          sp.method ?? "BANK_TRANSFER", sp.reference ?? null, sp.note ?? null, Boolean(sp.isCorrection),
          sp.parentPaymentId ?? null, sp.correctionReason ?? null, actor.id,
          sp.idempotencyKey ?? null, Boolean(sp.isDemo), sp.createdAt ?? new Date().toISOString(), sp.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const cp of bundle.data.clientPayments) {
      await tx.query(
        `INSERT INTO "ClientPayment" ("id", "clientInvoiceId", "clientId", "periodMonth", "amount", "paymentDate", "method", "reference", "note", "isCorrection", "parentPaymentId", "correctionReason", "actorId", "idempotencyKey", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7::"PaymentMethod",$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          cp.id, cp.clientInvoiceId, cp.clientId, cp.periodMonth, cp.amount, cp.paymentDate,
          cp.method ?? "BANK_TRANSFER", cp.reference ?? null, cp.note ?? null, Boolean(cp.isCorrection),
          cp.parentPaymentId ?? null, cp.correctionReason ?? null, actor.id,
          cp.idempotencyKey ?? null, Boolean(cp.isDemo), cp.createdAt ?? new Date().toISOString(), cp.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    for (const pa of bundle.data.paymentAdjustments) {
      await tx.query(
        `INSERT INTO "PaymentAdjustment" ("id", "targetType", "targetId", "amount", "adjustmentDate", "reason", "actorId", "isDemo", "createdAt", "updatedAt")
         VALUES ($1,$2::"AdjustmentTargetType",$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          pa.id, pa.targetType, pa.targetId, pa.amount, pa.adjustmentDate, pa.reason, actor.id,
          Boolean(pa.isDemo), pa.createdAt ?? new Date().toISOString(), pa.updatedAt ?? new Date().toISOString(),
        ]
      );
    }

    await tx.query(
      `INSERT INTO "BackupManifest" ("id", "kind", "schemaVersion", "checksum", "rowCountsJson", "status", "actorId", "note", "createdAt")
       VALUES ($1, $2::"BackupKind", $3, $4, $5::jsonb, 'SUCCESS', $6, $7, NOW())`,
      [newId(), kind, bundle.schemaVersion, bundle.checksum, JSON.stringify(bundle.rowCounts), actor.id, reason]
    );

    await recordAuditEvent(tx, {
      entityType: "BackupManifest",
      entityId: bundle.checksum,
      action: kind,
      reason,
      afterJson: { rowCounts: bundle.rowCounts, checksum: bundle.checksum },
      actorId: actor.id,
      actorName: actor.operatorName,
      ipAddress,
    });

    return { restoredCounts: bundle.rowCounts, checksum: bundle.checksum };
  });
}

export async function importFullJsonBackup(
  rawBundle: unknown,
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
) {
  const bundle = validateAndVerifyBundle(rawBundle);
  return applyRestoreInTransaction(bundle, actor, "JSON_IMPORT", reason, ipAddress);
}

// --- AES-256-GCM encryption for sensitive fields in Google Sheets ---

function getEncryptionKey(): Buffer {
  const hex =
    process.env.BACKUP_ENCRYPTION_KEY ||
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const key = Buffer.from(hex.slice(0, 64), "hex");
  if (key.length !== 32) {
    throw new AppError("INTERNAL_ERROR", "BACKUP_ENCRYPTION_KEY must be a 64-char hex key (32 bytes)", 500);
  }
  return key;
}

export function encryptSensitiveValue(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSensitiveValue(ciphertext: string): string {
  if (!ciphertext.startsWith("enc:v1:")) return ciphertext;
  const parts = ciphertext.split(":");
  if (parts.length !== 5) {
    throw new AppError("VALIDATION_ERROR", "Invalid encrypted field format in Google Sheets backup", 400);
  }
  const iv = Buffer.from(parts[2]!, "hex");
  const tag = Buffer.from(parts[3]!, "hex");
  const encrypted = Buffer.from(parts[4]!, "hex");
  const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function buildEncryptedSheetsSnapshot(bundle: BackupBundle): Record<string, string[][]> {
  const protectedEmployees = bundle.data.employees.map((e) => ({
    ...e,
    aadhaar: e.aadhaar ? encryptSensitiveValue(String(e.aadhaar)) : "",
    bankAccount: e.bankAccount ? encryptSensitiveValue(String(e.bankAccount)) : "",
  }));

  const toRows = (items: Array<Record<string, unknown>>): string[][] => {
    if (items.length === 0) return [["_empty"]];
    const headers = Object.keys(items[0]!);
    const rows = items.map((item) =>
      headers.map((h) => (item[h] === null || item[h] === undefined ? "" : JSON.stringify(item[h])))
    );
    return [headers, ...rows];
  };

  return {
    Manifest: [
      ["schemaVersion", "createdAt", "checksum", "rowCountsJson"],
      [bundle.schemaVersion, bundle.createdAt, bundle.checksum, JSON.stringify(bundle.rowCounts)],
    ],
    WorkspaceSettings: toRows([bundle.data.workspaceSettings as unknown as Record<string, unknown>]),
    Clients: toRows(bundle.data.clients),
    Sites: toRows(bundle.data.sites),
    Employees: toRows(protectedEmployees),
    AttendanceEntries: toRows(bundle.data.attendanceEntries),
    Advances: toRows(bundle.data.advances),
    PayrollRuns: toRows(bundle.data.payrollRuns),
    PayrollLines: toRows(bundle.data.payrollLines),
    ClientInvoices: toRows(bundle.data.clientInvoices),
    SalaryPayments: toRows(bundle.data.salaryPayments),
    ClientPayments: toRows(bundle.data.clientPayments),
    PaymentAdjustments: toRows(bundle.data.paymentAdjustments),
  };
}

export function parseAndVerifySheetsSnapshot(tabs: Record<string, string[][]>): BackupBundle {
  const manifestRows = tabs["Manifest"];
  if (!manifestRows || manifestRows.length < 2) {
    throw new AppError("VALIDATION_ERROR", "Manifest tab missing or empty in Google Sheets backup", 400);
  }
  const [schemaVersion, createdAt, checksum, rowCountsJson] = manifestRows[1]!;
  if (schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new AppError("VALIDATION_ERROR", `Unsupported Sheets schema version: ${schemaVersion}`, 400);
  }

  const fromRows = (rows: string[][] | undefined): Array<Record<string, unknown>> => {
    if (!rows || rows.length <= 1 || rows[0]?.[0] === "_empty") return [];
    const headers = rows[0]!;
    return rows.slice(1).map((r) => {
      const obj: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        const cell = r[i];
        if (cell === undefined || cell === "") {
          obj[h] = null;
        } else {
          try {
            obj[h] = JSON.parse(cell);
          } catch {
            obj[h] = cell;
          }
        }
      });
      return obj;
    });
  };

  const wsRows = fromRows(tabs["WorkspaceSettings"]);
  const ws = wsRows[0];
  if (!ws) {
    throw new AppError("VALIDATION_ERROR", "WorkspaceSettings tab is empty", 400);
  }

  const rawEmployees = fromRows(tabs["Employees"]).map((e) => ({
    ...e,
    aadhaar: e.aadhaar ? decryptSensitiveValue(String(e.aadhaar)) : "",
    bankAccount: e.bankAccount ? decryptSensitiveValue(String(e.bankAccount)) : null,
  }));

  const data = {
    workspaceSettings: {
      id: String(ws.id ?? "default"),
      workspaceName: String(ws.workspaceName),
      workspaceIcon: String(ws.workspaceIcon),
      operatorName: String(ws.operatorName),
      demoMode: Boolean(ws.demoMode),
    },
    clients: fromRows(tabs["Clients"]),
    sites: fromRows(tabs["Sites"]),
    employees: rawEmployees,
    attendanceEntries: fromRows(tabs["AttendanceEntries"]),
    advances: fromRows(tabs["Advances"]),
    payrollRuns: fromRows(tabs["PayrollRuns"]),
    payrollLines: fromRows(tabs["PayrollLines"]),
    clientInvoices: fromRows(tabs["ClientInvoices"]),
    salaryPayments: fromRows(tabs["SalaryPayments"]),
    clientPayments: fromRows(tabs["ClientPayments"]),
    paymentAdjustments: fromRows(tabs["PaymentAdjustments"]),
    auditEvents: [],
  };

  const parsedCounts = JSON.parse(rowCountsJson || "{}") as Record<string, number>;
  return validateAndVerifyBundle({
    version: 1,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    createdAt: createdAt || new Date().toISOString(),
    rowCounts: parsedCounts,
    checksum: checksum || "",
    data: { ...data, auditEvents: [] },
  });
}

function getGoogleSheetsClient() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;

  if (!email || !key || !spreadsheetId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Google Sheets backup is not configured on the server (missing GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY, or GOOGLE_SPREADSHEET_ID).",
      400
    );
  }

  const auth = new google.auth.JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  return { sheets: google.sheets({ version: "v4", auth }), spreadsheetId };
}

export async function syncToGoogleSheets(actor: AuthUser, ipAddress?: string | null) {
  const bundle = await exportFullJsonBackup(actor, ipAddress);
  // Compute checksum without auditEvents for Sheets parity
  const sheetsBundle: BackupBundle = {
    ...bundle,
    rowCounts: computeRowCounts({ ...bundle.data, auditEvents: [] }),
    checksum: computeBundleChecksum({ ...bundle.data, auditEvents: [] }),
    data: { ...bundle.data, auditEvents: [] },
  };
  const tabs = buildEncryptedSheetsSnapshot(sheetsBundle);
  const { sheets, spreadsheetId } = getGoogleSheetsClient();

  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const existingTitles = new Set(meta.data.sheets?.map((s) => s.properties?.title).filter(Boolean));

  const missingTabs = GOOGLE_SHEETS_TABS.filter((t) => !existingTitles.has(t));
  if (missingTabs.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
      },
    });
  }

  for (const [tabName, values] of Object.entries(tabs)) {
    await sheets.spreadsheets.values.clear({ spreadsheetId, range: `${tabName}!A:Z` });
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${tabName}!A1`,
      valueInputOption: "RAW",
      requestBody: { values },
    });
  }

  const db = await getDb();
  await db.query(
    `INSERT INTO "BackupManifest" ("id", "kind", "schemaVersion", "checksum", "rowCountsJson", "status", "actorId", "note", "createdAt")
     VALUES ($1, 'GOOGLE_SHEETS_SYNC'::"BackupKind", $2, $3, $4::jsonb, 'SUCCESS', $5, 'Synced encrypted snapshot to Google Sheets', NOW())`,
    [newId(), sheetsBundle.schemaVersion, sheetsBundle.checksum, JSON.stringify(sheetsBundle.rowCounts), actor.id]
  );

  return { checksum: sheetsBundle.checksum, rowCounts: sheetsBundle.rowCounts };
}

export async function verifyGoogleSheetsBackup() {
  const { sheets, spreadsheetId } = getGoogleSheetsClient();
  const tabs: Record<string, string[][]> = {};
  for (const tabName of GOOGLE_SHEETS_TABS) {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${tabName}!A:Z` });
    tabs[tabName] = (res.data.values as string[][] | undefined) ?? [];
  }
  const verified = parseAndVerifySheetsSnapshot(tabs);
  return { valid: true, checksum: verified.checksum, rowCounts: verified.rowCounts, createdAt: verified.createdAt };
}

export async function restoreFromGoogleSheets(
  reason: string,
  actor: AuthUser,
  ipAddress?: string | null
) {
  const { sheets, spreadsheetId } = getGoogleSheetsClient();
  const tabs: Record<string, string[][]> = {};
  for (const tabName of GOOGLE_SHEETS_TABS) {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${tabName}!A:Z` });
    tabs[tabName] = (res.data.values as string[][] | undefined) ?? [];
  }
  const bundle = parseAndVerifySheetsSnapshot(tabs);
  return applyRestoreInTransaction(bundle, actor, "GOOGLE_SHEETS_RESTORE", reason, ipAddress);
}

export async function listBackupManifests() {
  const db = await getDb();
  const res = await db.query<Record<string, unknown>>(
    `SELECT bm.*, u."operatorName" AS "actorName"
     FROM "BackupManifest" bm
     LEFT JOIN "User" u ON u."id" = bm."actorId"
     ORDER BY bm."createdAt" DESC
     LIMIT 20`
  );
  return res.rows;
}
