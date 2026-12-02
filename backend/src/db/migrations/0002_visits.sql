CREATE TYPE "public"."quarantine_kind" AS ENUM('entry', 'exit');--> statement-breakpoint
CREATE TABLE "blocs" (
	"number" smallint PRIMARY KEY NOT NULL,
	"representative_name" text,
	"representative_phone" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocs_number_range" CHECK ("blocs"."number" BETWEEN 1 AND 11)
);
--> statement-breakpoint
CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid,
	"guard_id" uuid NOT NULL,
	"bloc" smallint NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"offline" boolean NOT NULL,
	"reason" text,
	CONSTRAINT "calls_reason_length" CHECK ("calls"."reason" IS NULL OR length("calls"."reason") <= 200)
);
--> statement-breakpoint
CREATE TABLE "exit_without_entry_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"guard_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"offline" boolean NOT NULL,
	"photo_id" uuid
);
--> statement-breakpoint
CREATE TABLE "idempotency_records" (
	"key" uuid PRIMARY KEY NOT NULL,
	"guard_id" uuid NOT NULL,
	"route" text NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"status" smallint NOT NULL,
	"response" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" "bytea" NOT NULL,
	"width" smallint,
	"height" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "photos_max_2mb" CHECK ("photos"."bytes" > 0 AND "photos"."bytes" <= 2097152)
);
--> statement-breakpoint
CREATE TABLE "quarantined_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"kind" "quarantine_kind" NOT NULL,
	"payload" jsonb NOT NULL,
	"photo_id" uuid,
	"reason" text NOT NULL,
	"made_by_guard_id" uuid,
	"submitted_by_guard_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	CONSTRAINT "quarantined_items_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plate" text NOT NULL,
	"plate_nonstandard" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicles_plate_unique" UNIQUE("plate")
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"bloc" smallint NOT NULL,
	"apartment" smallint NOT NULL,
	"entry_guard_id" uuid NOT NULL,
	"entered_at" timestamp with time zone NOT NULL,
	"entry_captured_at" timestamp with time zone NOT NULL,
	"entry_sent_at" timestamp with time zone NOT NULL,
	"entry_offline" boolean NOT NULL,
	"entry_photo_id" uuid,
	"entry_without_photo" boolean NOT NULL,
	"exit_guard_id" uuid,
	"exited_at" timestamp with time zone,
	"exit_captured_at" timestamp with time zone,
	"exit_sent_at" timestamp with time zone,
	"exit_offline" boolean,
	"exit_photo_id" uuid,
	"exit_without_photo" boolean,
	"closed_on_reentry" boolean DEFAULT false NOT NULL,
	CONSTRAINT "visits_apartment_range" CHECK ("visits"."apartment" BETWEEN 1 AND 42),
	CONSTRAINT "visits_entry_photo_xor_flag" CHECK (("visits"."entry_photo_id" IS NULL) = "visits"."entry_without_photo"),
	CONSTRAINT "visits_exit_after_entry" CHECK ("visits"."exited_at" IS NULL OR "visits"."exited_at" >= "visits"."entered_at"),
	CONSTRAINT "visits_exit_fields_together" CHECK (("visits"."exited_at" IS NULL) = ("visits"."exit_guard_id" IS NULL)
        AND ("visits"."exited_at" IS NULL) = ("visits"."exit_captured_at" IS NULL)
        AND ("visits"."exited_at" IS NULL) = ("visits"."exit_sent_at" IS NULL)
        AND ("visits"."exited_at" IS NULL) = ("visits"."exit_offline" IS NULL)
        AND ("visits"."exited_at" IS NULL) = ("visits"."exit_without_photo" IS NULL)),
	CONSTRAINT "visits_exit_photo_only_when_exited" CHECK ("visits"."exit_photo_id" IS NULL OR "visits"."exited_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_guard_id_guards_id_fk" FOREIGN KEY ("guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_bloc_blocs_number_fk" FOREIGN KEY ("bloc") REFERENCES "public"."blocs"("number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_without_entry_events" ADD CONSTRAINT "exit_without_entry_events_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_without_entry_events" ADD CONSTRAINT "exit_without_entry_events_guard_id_guards_id_fk" FOREIGN KEY ("guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_without_entry_events" ADD CONSTRAINT "exit_without_entry_events_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_items" ADD CONSTRAINT "quarantined_items_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_items" ADD CONSTRAINT "quarantined_items_made_by_guard_id_guards_id_fk" FOREIGN KEY ("made_by_guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_items" ADD CONSTRAINT "quarantined_items_submitted_by_guard_id_guards_id_fk" FOREIGN KEY ("submitted_by_guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_bloc_blocs_number_fk" FOREIGN KEY ("bloc") REFERENCES "public"."blocs"("number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_entry_guard_id_guards_id_fk" FOREIGN KEY ("entry_guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_entry_photo_id_photos_id_fk" FOREIGN KEY ("entry_photo_id") REFERENCES "public"."photos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_exit_guard_id_guards_id_fk" FOREIGN KEY ("exit_guard_id") REFERENCES "public"."guards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_exit_photo_id_photos_id_fk" FOREIGN KEY ("exit_photo_id") REFERENCES "public"."photos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idempotency_records_created_at" ON "idempotency_records" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "visits_one_open_per_vehicle" ON "visits" USING btree ("vehicle_id") WHERE "visits"."exited_at" IS NULL;--> statement-breakpoint
CREATE INDEX "visits_entered_at" ON "visits" USING btree ("entered_at");--> statement-breakpoint
CREATE INDEX "visits_exited_at" ON "visits" USING btree ("exited_at");