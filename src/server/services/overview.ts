import { getDb } from "../db/client";
import { roundMoney, subMoney, compareMoney } from "@/lib/money";

export interface OverviewMetrics {
  periodMonth: string;
  activeEmployees: number;
  salaryTotal: string;
  salaryPaid: string;
  salaryPending: string;
  clientTotal: string;
  clientReceived: string;
  clientPending: string;
  recentPayments: Array<{
    id: string;
    kind: "SALARY" | "CLIENT";
    partyName: string;
    periodMonth: string;
    amount: string;
    paymentDate: string;
    method: string;
    note: string | null;
    isCorrection: boolean;
  }>;
}

export async function getOverviewMetrics(periodMonth: string): Promise<OverviewMetrics> {
  const db = await getDb();

  const empRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS "count" FROM "Employee" WHERE "deletedAt" IS NULL AND "status" = 'ACTIVE'`
  );
  const activeEmployees = Number(empRes.rows[0]?.count ?? 0);

  const salRes = await db.query<{ netTotal: string; paidTotal: string }>(
    `SELECT COALESCE(SUM(pl."netPay"), 0)::text AS "netTotal",
            COALESCE(SUM(pl."paidAmount"), 0)::text AS "paidTotal"
     FROM "PayrollLine" pl
     JOIN "PayrollRun" pr ON pr."id" = pl."payrollRunId"
     WHERE pr."periodMonth" = $1
       AND pr."version" = (
         SELECT MAX(pr2."version") FROM "PayrollRun" pr2 WHERE pr2."periodMonth" = $1
       )`,
    [periodMonth]
  );
  const salaryTotal = roundMoney(salRes.rows[0]?.netTotal ?? "0");
  const salaryPaid = roundMoney(salRes.rows[0]?.paidTotal ?? "0");
  const salPend = subMoney(salaryTotal, salaryPaid);
  const salaryPending = compareMoney(salPend, "0") < 0 ? "0.00" : salPend;

  const cliRes = await db.query<{ total: string; paid: string }>(
    `SELECT COALESCE(SUM("totalAmount"), 0)::text AS "total",
            COALESCE(SUM("paidAmount"), 0)::text AS "paid"
     FROM "ClientInvoice"
     WHERE "periodMonth" = $1`,
    [periodMonth]
  );
  const clientTotal = roundMoney(cliRes.rows[0]?.total ?? "0");
  const clientReceived = roundMoney(cliRes.rows[0]?.paid ?? "0");
  const cliPend = subMoney(clientTotal, clientReceived);
  const clientPending = compareMoney(cliPend, "0") < 0 ? "0.00" : cliPend;

  const recentRes = await db.query<Record<string, unknown>>(
    `SELECT * FROM (
       SELECT sp."id", 'SALARY' AS "kind", e."name" AS "partyName", sp."periodMonth",
              sp."amount"::text, sp."paymentDate", sp."method"::text, sp."note", sp."isCorrection", sp."createdAt"
       FROM "SalaryPayment" sp
       JOIN "Employee" e ON e."id" = sp."employeeId"
       UNION ALL
       SELECT cp."id", 'CLIENT' AS "kind", c."name" AS "partyName", cp."periodMonth",
              cp."amount"::text, cp."paymentDate", cp."method"::text, cp."note", cp."isCorrection", cp."createdAt"
       FROM "ClientPayment" cp
       JOIN "Client" c ON c."id" = cp."clientId"
     ) combined
     ORDER BY "paymentDate" DESC, "createdAt" DESC
     LIMIT 10`
  );

  return {
    periodMonth,
    activeEmployees,
    salaryTotal,
    salaryPaid,
    salaryPending,
    clientTotal,
    clientReceived,
    clientPending,
    recentPayments: recentRes.rows.map((r) => ({
      id: String(r.id),
      kind: r.kind as "SALARY" | "CLIENT",
      partyName: String(r.partyName),
      periodMonth: String(r.periodMonth),
      amount: roundMoney(String(r.amount)),
      paymentDate: new Date(String(r.paymentDate)).toISOString().slice(0, 10),
      method: String(r.method),
      note: r.note ? String(r.note) : null,
      isCorrection: Boolean(r.isCorrection),
    })),
  };
}
