ALTER TABLE "servers" ADD COLUMN "registration_token" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "agent_token_hash" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "agent_version" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "stats" jsonb;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "desired" jsonb;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "applied_revision" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "agent_error" text;