-- Cap commission reminder retries. A failing email address must not make the
-- sweep retry forever; after the cap the Admin gets a notice instead.
ALTER TABLE "CommissionSchedule" ADD COLUMN "reminderAttempts" INTEGER NOT NULL DEFAULT 0;
