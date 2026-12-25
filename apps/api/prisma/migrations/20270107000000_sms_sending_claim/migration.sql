-- One dispatcher owns a row at a time: a claim state stops duplicate SMS
-- from two API instances or a retried tick.
ALTER TYPE "CustomerNotificationStatus" ADD VALUE IF NOT EXISTS 'SENDING';
