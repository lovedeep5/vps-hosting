CREATE TABLE "locations" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"city" text,
	"sort" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offers" (
	"id" text PRIMARY KEY NOT NULL,
	"tier" text NOT NULL,
	"size" text NOT NULL,
	"region" text NOT NULL,
	"provider" text NOT NULL,
	"sku" text NOT NULL,
	"cpu" integer NOT NULL,
	"memory_gb" integer NOT NULL,
	"disk_gb" integer NOT NULL,
	"arch" text DEFAULT 'x86' NOT NULL,
	"cost" integer NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"in_stock" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"size" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"cpu" integer NOT NULL,
	"memory_gb" integer NOT NULL,
	"disk_gb" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"by_user_id" text NOT NULL,
	"tier" text NOT NULL,
	"size" text NOT NULL,
	"months" integer NOT NULL,
	"from_price" integer NOT NULL,
	"to_price" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tier_plans" (
	"tier" text NOT NULL,
	"size" text NOT NULL,
	"on_sale" boolean DEFAULT true NOT NULL,
	"min_profit" integer NOT NULL,
	"price_1" integer NOT NULL,
	"price_3" integer NOT NULL,
	"price_6" integer NOT NULL,
	"price_12" integer NOT NULL,
	CONSTRAINT "tier_plans_tier_size_pk" PRIMARY KEY("tier","size")
);
