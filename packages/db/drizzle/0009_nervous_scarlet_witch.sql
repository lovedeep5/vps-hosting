CREATE TABLE "servers" (
	"id" text PRIMARY KEY NOT NULL,
	"instance_id" text NOT NULL,
	"provider" text NOT NULL,
	"name" text NOT NULL,
	"provider_id" text,
	"ip" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'creating' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "instance_jobs" ADD COLUMN "note" text;--> statement-breakpoint
CREATE UNIQUE INDEX "servers_instance_live_idx" ON "servers" USING btree ("instance_id") WHERE "servers"."status" <> 'deleted';