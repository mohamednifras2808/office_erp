import { describe, expect, it } from "vitest";
import {
  addMoney,
  computePaymentStatus,
  formatINR,
  mulMoney,
  subMoney,
} from "@/lib/money";
import {
  createEmployeeSchema,
  createPaymentSchema,
  maskAadhaar,
} from "@/lib/validation";
import {
  buildEncryptedSheetsSnapshot,
  computeBundleChecksum,
  parseAndVerifySheetsSnapshot,
  type BackupBundle,
} from "@/server/services/backup";

describe("Money and INR formatting", () => {
  it("performs exact decimal arithmetic without floating point drift", () => {
    expect(addMoney("0.10", "0.20")).toBe("0.30");
    expect(subMoney("16500.00", "8250.25")).toBe("8249.75");
    expect(mulMoney("550.00", "26")).toBe("14300.00");
  });

  it("formats Indian currency correctly", () => {
    expect(formatINR("1234567.50")).toBe("₹12,34,567.50");
    expect(formatINR("850.00")).toBe("₹850.00");
  });

  it("computes unpaid, partial, and paid statuses", () => {
    expect(computePaymentStatus("10000.00", "0.00")).toBe("UNPAID");
    expect(computePaymentStatus("10000.00", "4500.00")).toBe("PARTIAL");
    expect(computePaymentStatus("10000.00", "10000.00")).toBe("PAID");
  });
});

describe("Validation rules", () => {
  it("creates an employee with only name, phone, and Aadhaar; PAN optional", () => {
    const parsed = createEmployeeSchema.parse({
      name: "Ramesh Kumar",
      phone: "9876543210",
      aadhaar: "1234 5678 9012",
    });
    expect(parsed.name).toBe("Ramesh Kumar");
    expect(parsed.aadhaar).toBe("123456789012");
    expect(parsed.pan).toBeNull();
    expect(parsed.classification).toBe("GUARD");
  });

  it("rejects non-Guard/Supervisor classifications", () => {
    const res = createEmployeeSchema.safeParse({
      name: "Test",
      phone: "9876543210",
      aadhaar: "123456789012",
      classification: "MANAGER",
    });
    expect(res.success).toBe(false);
  });

  it("rejects negative payments unless explicit correction with reason", () => {
    const bad = createPaymentSchema.safeParse({
      amount: "-500.00",
      paymentDate: "2026-12-10",
      method: "CASH",
    });
    expect(bad.success).toBe(false);

    const good = createPaymentSchema.safeParse({
      amount: "-500.00",
      paymentDate: "2026-12-10",
      method: "CASH",
      isCorrection: true,
      correctionReason: "Duplicate bank transfer reversed",
    });
    expect(good.success).toBe(true);
  });

  it("masks Aadhaar unless authorized", () => {
    expect(maskAadhaar("123456789012", false)).toBe("XXXX XXXX 9012");
    expect(maskAadhaar("123456789012", true)).toBe("1234 5678 9012");
  });
});

describe("Google Sheets encrypted backup contract", () => {
  it("encrypts sensitive fields in Sheets tabs and verifies checksum on parse", () => {
    const data: BackupBundle["data"] = {
      workspaceSettings: {
        id: "default",
        workspaceName: "Cordial Security Management & Services",
        workspaceIcon: "shield",
        operatorName: "Director",
        demoMode: false,
      },
      clients: [],
      sites: [],
      employees: [
        {
          id: "emp1",
          name: "Suresh",
          phone: "9876543210",
          aadhaar: "123456789012",
          bankAccount: "998877665544",
        },
      ],
      attendanceEntries: [],
      advances: [],
      payrollRuns: [],
      payrollLines: [],
      clientInvoices: [],
      salaryPayments: [],
      clientPayments: [],
      paymentAdjustments: [],
      auditEvents: [],
    };
    const bundle: BackupBundle = {
      version: 1,
      schemaVersion: "1.0.0",
      createdAt: "2026-12-14T10:00:00.000Z",
      rowCounts: {
        clients: 0,
        sites: 0,
        employees: 1,
        attendanceEntries: 0,
        advances: 0,
        payrollRuns: 0,
        payrollLines: 0,
        clientInvoices: 0,
        salaryPayments: 0,
        clientPayments: 0,
        paymentAdjustments: 0,
        auditEvents: 0,
      },
      checksum: computeBundleChecksum(data),
      data,
    };

    const tabs = buildEncryptedSheetsSnapshot(bundle);
    const empRowText = JSON.stringify(tabs["Employees"]);
    expect(empRowText).not.toContain("123456789012");
    expect(empRowText).not.toContain("998877665544");
    expect(empRowText).toContain("enc:v1:");

    const parsed = parseAndVerifySheetsSnapshot(tabs);
    expect(parsed.data.employees[0]?.aadhaar).toBe("123456789012");
    expect(parsed.data.employees[0]?.bankAccount).toBe("998877665544");
    expect(parsed.checksum).toBe(bundle.checksum);
  });
});
