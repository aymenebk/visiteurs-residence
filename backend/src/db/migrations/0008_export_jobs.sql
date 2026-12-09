CREATE TYPE "public"."export_format" AS ENUM('csv', 'pdf');--> statement-breakpoint
CREATE TYPE "public"."export_status" AS ENUM('queued', 'running', 'done', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "export_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"format" "export_format" NOT NULL,
	"filters" jsonb NOT NULL,
	"status" "export_status" DEFAULT 'queued' NOT NULL,
	"total_rows" integer,
	"done_rows" integer DEFAULT 0 NOT NULL,
	"bytes" bigint,
	"error" text,
	"file_name" text,
	"requested_by" text DEFAULT 'supervisor' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	CONSTRAINT "export_jobs_done_rows" CHECK ("export_jobs"."done_rows" >= 0)
);
--> statement-breakpoint
CREATE INDEX "export_jobs_queue" ON "export_jobs" USING btree ("created_at") WHERE "export_jobs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "export_jobs_expiry" ON "export_jobs" USING btree ("expires_at") WHERE "export_jobs"."expires_at" IS NOT NULL;