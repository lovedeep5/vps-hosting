ALTER TABLE "instances" ADD COLUMN "time_zone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "secrets" text;