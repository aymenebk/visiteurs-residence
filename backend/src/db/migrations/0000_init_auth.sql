CREATE TYPE "public"."audit_actor_role" AS ENUM('guard', 'supervisor', 'anonymous');--> statement-breakpoint
CREATE TYPE "public"."audit_outcome" AS ENUM('success', 'failure', 'denied');--> statement-breakpoint
CREATE TYPE "public"."session_end_reason" AS ENUM('logout', 'idle_timeout', 'expired', 'password_changed', 'deactivated');--> statement-breakpoint
CREATE TYPE "public"."session_role" AS ENUM('guard', 'supervisor');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_role" "audit_actor_role" NOT NULL,
	"actor_guard_id" uuid,
	"attempted_identifier" text,
	"action" text NOT NULL,
	"outcome" "audit_outcome" NOT NULL,
	"source_ip" "inet",
	"device_id" text,
	"details" jsonb
);
--> statement-breakpoint
CREATE TABLE "guard_login_attempts" (
	"identifier_key" text PRIMARY KEY NOT NULL,
	"failed_count" smallint NOT NULL,
	"locked_until" timestamp with time zone,
	"last_failed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "guard_login_attempts_count" CHECK ("guard_login_attempts"."failed_count" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE TABLE "guards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"password_hash" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"password_changed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guards_identifier_unique" UNIQUE("identifier"),
	CONSTRAINT "guards_identifier_normalized" CHECK ("guards"."identifier" = lower(btrim("guards"."identifier")) AND length("guards"."identifier") > 0)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"role" "session_role" NOT NULL,
	"guard_id" uuid,
	"device_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" "session_end_reason",
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "sessions_guard_iff_role" CHECK (("sessions"."role" = 'guard') = ("sessions"."guard_id" IS NOT NULL)),
	CONSTRAINT "sessions_end_reason_iff_ended" CHECK (("sessions"."ended_at" IS NULL) = ("sessions"."end_reason" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "supervisor" (
	"id" smallint PRIMARY KEY NOT NULL,
	"password_hash" text NOT NULL,
	"password_changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "supervisor_single_row" CHECK ("supervisor"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "supervisor_login_throttle" (
	"source_key" text PRIMARY KEY NOT NULL,
	"failed_count" integer NOT NULL,
	"next_allowed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "supervisor_login_throttle_count" CHECK ("supervisor_login_throttle"."failed_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_guard_id_guards_id_fk" FOREIGN KEY ("actor_guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_guard_id_guards_id_fk" FOREIGN KEY ("guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_open_by_guard" ON "sessions" USING btree ("guard_id") WHERE "sessions"."ended_at" IS NULL;