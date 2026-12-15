CREATE TABLE "apps" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"version" text NOT NULL,
	"min_size" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checkout_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"input" jsonb NOT NULL,
	"quote" jsonb NOT NULL,
	"coupon_id" text,
	"credit_id" text,
	"status" text DEFAULT 'open' NOT NULL,
	"error" text,
	"instance_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupon_redemptions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"coupon_id" text NOT NULL,
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"discount" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"value" integer NOT NULL,
	"applies" text NOT NULL,
	"count" integer,
	"tiers" jsonb,
	"sizes" jsonb,
	"periods" jsonb,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"max_uses" integer,
	"once_per_customer" boolean DEFAULT false NOT NULL,
	"new_customers_only" boolean DEFAULT false NOT NULL,
	"allow_stacking" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credits" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"amount" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"card_fingerprint" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"org_id" text PRIMARY KEY NOT NULL,
	"card_brand" text,
	"card_last4" text,
	"card_fingerprint" text,
	"card_fails_at_renewal" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instances" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_by" text NOT NULL,
	"name" text NOT NULL,
	"app_id" text NOT NULL,
	"tier" text NOT NULL,
	"size" text NOT NULL,
	"region" text NOT NULL,
	"months" integer NOT NULL,
	"status" text DEFAULT 'ordered' NOT NULL,
	"offer_id" text NOT NULL,
	"offer_cost" integer NOT NULL,
	"cancel_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" text PRIMARY KEY NOT NULL,
	"number" bigserial NOT NULL,
	"org_id" text NOT NULL,
	"subscription_id" text NOT NULL,
	"description" text NOT NULL,
	"amount" integer NOT NULL,
	"discount" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"org_id" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"instance_id" text NOT NULL,
	"org_id" text NOT NULL,
	"months" integer NOT NULL,
	"price" integer NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"coupon_id" text,
	"coupon_payments_left" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "checkout_sessions_org_idx" ON "checkout_sessions" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "coupon_redemptions_coupon_idx" ON "coupon_redemptions" USING btree ("coupon_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coupon_redemptions_invoice_idx" ON "coupon_redemptions" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coupons_code_idx" ON "coupons" USING btree ("code");--> statement-breakpoint
CREATE INDEX "credits_user_idx" ON "credits" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "credits_welcome_user_idx" ON "credits" USING btree ("user_id") WHERE "credits"."kind" = 'welcome';--> statement-breakpoint
CREATE UNIQUE INDEX "credits_welcome_card_idx" ON "credits" USING btree ("card_fingerprint") WHERE "credits"."kind" = 'welcome' and "credits"."used_at" is not null;--> statement-breakpoint
CREATE INDEX "instances_org_idx" ON "instances" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "instances_name_live_idx" ON "instances" USING btree ("name") WHERE "instances"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "invoices_org_idx" ON "invoices" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_instance_idx" ON "subscriptions" USING btree ("instance_id");--> statement-breakpoint
CREATE INDEX "subscriptions_org_idx" ON "subscriptions" USING btree ("org_id");