ALTER TABLE "Employee" ADD COLUMN "employeeCode" TEXT;

WITH numbered AS (
  SELECT
    e."id",
    COALESCE(c."id", 'UNASSIGNED') AS "clientId",
    e."classification",
    ROW_NUMBER() OVER (
      PARTITION BY COALESCE(c."id", 'UNASSIGNED'), e."classification"
      ORDER BY e."createdAt" ASC, e."id" ASC
    ) AS "sequence"
  FROM "Employee" e
  LEFT JOIN "Site" s ON s."id" = e."siteId"
  LEFT JOIN "Client" c ON c."id" = s."clientId"
)
UPDATE "Employee" e
SET "employeeCode" = CONCAT(
  'CL-',
  UPPER(SUBSTRING(numbered."clientId" FROM 1 FOR 6)),
  '-',
  CASE numbered."classification" WHEN 'SUPERVISOR' THEN 'S' ELSE 'G' END,
  '-',
  LPAD(numbered."sequence"::text, 3, '0')
)
FROM numbered
WHERE e."id" = numbered."id";

ALTER TABLE "Employee" ALTER COLUMN "employeeCode" SET NOT NULL;
CREATE UNIQUE INDEX "Employee_employeeCode_key" ON "Employee"("employeeCode");
