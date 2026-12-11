-- One-day-before email flag for a scheduled commission rate.
ALTER TABLE "CommissionSchedule" ADD COLUMN "reminderSentAt" TIMESTAMP(3);
