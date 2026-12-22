-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastSummaryOn" DATE,
ADD COLUMN     "pushPaused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "remind3Days" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "reminderHour" INTEGER NOT NULL DEFAULT 9,
ADD COLUMN     "weeklySummary" BOOLEAN NOT NULL DEFAULT true;
