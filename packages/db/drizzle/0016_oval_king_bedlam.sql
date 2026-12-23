CREATE TABLE "backup_storage" (
	"id" text PRIMARY KEY NOT NULL,
	"endpoint" text DEFAULT '' NOT NULL,
	"region" text DEFAULT 'auto' NOT NULL,
	"bucket" text NOT NULL,
	"access_key_id" text NOT NULL,
	"secret_key" text NOT NULL,
	"folder" text DEFAULT 'vps-backups' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backups" (
	"id" text PRIMARY KEY NOT NULL,
	"instance_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"day" text NOT NULL,
	"app_version" text DEFAULT '' NOT NULL,
	"step" text,
	"snapshot_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"size_bytes" bigint DEFAULT 0 NOT NULL,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "backup_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "backup_hour" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "backup_keep" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "repo_password" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "backup_request" jsonb;--> statement-breakpoint
CREATE INDEX "backups_instance_idx" ON "backups" USING btree ("instance_id","started_at");