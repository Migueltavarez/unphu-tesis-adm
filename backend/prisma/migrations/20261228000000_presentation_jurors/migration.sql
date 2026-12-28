-- CreateTable
CREATE TABLE "presentation_jurors" (
    "id" TEXT NOT NULL,
    "presentationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "presentation_jurors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "presentation_jurors_userId_idx" ON "presentation_jurors"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "presentation_jurors_presentationId_userId_key" ON "presentation_jurors"("presentationId", "userId");

-- AddForeignKey
ALTER TABLE "presentation_jurors" ADD CONSTRAINT "presentation_jurors_presentationId_fkey" FOREIGN KEY ("presentationId") REFERENCES "presentations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presentation_jurors" ADD CONSTRAINT "presentation_jurors_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Presentaciones existentes: vincula cada nombre con la cuenta de jurado que
-- se llama exactamente igual, solo si hay una única coincidencia. Los nombres
-- sin cuenta quedan sin vincular y Coordinación los asigna al reagendar.
INSERT INTO "presentation_jurors" ("id", "presentationId", "userId")
SELECT gen_random_uuid()::text, m."presentationId", m."userId"
FROM (
    SELECT p."id" AS "presentationId", MIN(u."id") AS "userId"
    FROM "presentations" p
    CROSS JOIN LATERAL unnest(p."juryMembers") AS j(name)
    JOIN "users" u
      ON u."role" IN ('JURADO', 'EVALUATOR')
     AND lower(trim(u."firstName" || ' ' || u."lastName")) = lower(trim(j.name))
    GROUP BY p."id", lower(trim(j.name))
    HAVING COUNT(DISTINCT u."id") = 1
) m
ON CONFLICT DO NOTHING;
