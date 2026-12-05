ALTER TYPE "public"."notification_type" ADD VALUE 'meeting_updated';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'meeting_cancelled';--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "reminder_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "cancelled_at" timestamp with time zone;