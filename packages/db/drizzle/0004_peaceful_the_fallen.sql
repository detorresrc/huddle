CREATE TYPE "public"."meeting_recurrence" AS ENUM('daily', 'weekdays', 'weekly', 'biweekly', 'monthly');--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "reminder_sent_for" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "recurrence" "meeting_recurrence";--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "recurrence_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "time_zone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "skipped_occurrences" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "ended_at" timestamp with time zone;