-- Modify "conversation_notifications" table
ALTER TABLE "conversation_notifications" ADD COLUMN "interrupt" boolean NOT NULL DEFAULT false;
-- Modify "conversation_subscriptions" table
ALTER TABLE "conversation_subscriptions" ADD COLUMN "interrupt" boolean NOT NULL DEFAULT false;
