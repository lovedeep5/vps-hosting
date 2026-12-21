ALTER TABLE "instances" ADD COLUMN "power" text DEFAULT 'on' NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "restart_count" integer DEFAULT 0 NOT NULL;