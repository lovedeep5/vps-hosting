CREATE TABLE "instance_metrics" (
	"instance_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"cpu_percent" integer,
	"memory_used_mb" integer,
	"memory_total_mb" integer,
	"disk_used_gb" integer,
	"disk_total_gb" integer,
	"response_ms" integer,
	"up" boolean,
	CONSTRAINT "instance_metrics_instance_id_at_pk" PRIMARY KEY("instance_id","at")
);
--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "health_failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "down_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "containers" jsonb;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "logs_request_id" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "logs_for" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "logs" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "logs_at" timestamp with time zone;