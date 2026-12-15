CREATE TABLE "instance_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"instance_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"steps" jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "health" text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "ipv4" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "instance_jobs_instance_idx" ON "instance_jobs" USING btree ("instance_id");