-- CreateEnum
CREATE TYPE "MeetingStatus" AS ENUM ('REQUESTED', 'CONFIRMED', 'DECLINED', 'CANCELLED');

-- AlterTable
ALTER TABLE "advisors" ADD COLUMN     "availability" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "meetings" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "reply" TEXT,
ADD COLUMN     "status" "MeetingStatus" NOT NULL DEFAULT 'CONFIRMED';

-- CreateIndex
CREATE INDEX "meetings_thesisWorkId_status_idx" ON "meetings"("thesisWorkId", "status");

