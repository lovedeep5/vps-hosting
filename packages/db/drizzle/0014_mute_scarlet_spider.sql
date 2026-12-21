CREATE TABLE "template_tests" (
	"id" text PRIMARY KEY NOT NULL,
	"version_id" text NOT NULL,
	"app_id" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"steps" jsonb NOT NULL,
	"note" text,
	"error" text,
	"simulated" boolean DEFAULT false NOT NULL,
	"result" jsonb,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "template_tests_version_idx" ON "template_tests" USING btree ("version_id");