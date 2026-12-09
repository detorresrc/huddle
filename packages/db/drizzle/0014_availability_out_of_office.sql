ALTER TABLE "user_preferences" ADD COLUMN "status_show_when_messaged" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "availability" text;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "availability_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "out_of_office_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "out_of_office_message" text;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "out_of_office_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "out_of_office_end" timestamp with time zone;
--> statement-breakpoint
-- "Pause notifications" becomes the Do not disturb availability, ending at the same time.
UPDATE "user_preferences" SET "availability" = 'dnd', "availability_until" = "dnd_until" WHERE "dnd_until" > now();