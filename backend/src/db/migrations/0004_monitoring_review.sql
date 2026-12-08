CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "public"."review_item_type" AS ENUM('visit_without_photo', 'exit_without_entry', 'nonstandard_plate', 'closed_on_reentry', 'offline_clock_drift', 'sync_quarantined');--> statement-breakpoint
CREATE TABLE "file_deletion_outbox" (
	"photo_id" uuid PRIMARY KEY NOT NULL,
	"enqueued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "review_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "review_item_type" NOT NULL,
	"visit_id" uuid,
	"vehicle_id" uuid,
	"event_id" uuid,
	"quarantine_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_note" text,
	CONSTRAINT "review_items_reference_matches_type" CHECK (num_nonnulls("review_items"."visit_id", "review_items"."vehicle_id", "review_items"."event_id", "review_items"."quarantine_id") = 1 AND CASE "review_items"."type"
        WHEN 'visit_without_photo' THEN "review_items"."visit_id" IS NOT NULL
        WHEN 'closed_on_reentry' THEN "review_items"."visit_id" IS NOT NULL
        WHEN 'offline_clock_drift' THEN "review_items"."visit_id" IS NOT NULL
        WHEN 'exit_without_entry' THEN "review_items"."event_id" IS NOT NULL
        WHEN 'nonstandard_plate' THEN "review_items"."vehicle_id" IS NOT NULL
        WHEN 'sync_quarantined' THEN "review_items"."quarantine_id" IS NOT NULL
      END),
	CONSTRAINT "review_items_note_length" CHECK ("review_items"."resolved_note" IS NULL OR length("review_items"."resolved_note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "visits" DROP CONSTRAINT "visits_entry_photo_xor_flag";--> statement-breakpoint
DROP INDEX "visits_entered_at";--> statement-breakpoint
ALTER TABLE "idempotency_records" ADD COLUMN "resource_id" uuid;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "entry_photo_deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "exit_photo_deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_event_id_exit_without_entry_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."exit_without_entry_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_quarantine_id_quarantined_items_id_fk" FOREIGN KEY ("quarantine_id") REFERENCES "public"."quarantined_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_items_open" ON "review_items" USING btree ("created_at" DESC NULLS FIRST) WHERE "review_items"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "vehicles_plate_trgm" ON "vehicles" USING gin ("plate" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "visits_entered_at_id_desc" ON "visits" USING btree ("entered_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "visits_bloc_apartment" ON "visits" USING btree ("bloc","apartment");--> statement-breakpoint
CREATE INDEX "visits_entry_guard_id" ON "visits" USING btree ("entry_guard_id");--> statement-breakpoint
CREATE INDEX "visits_exit_guard_id" ON "visits" USING btree ("exit_guard_id");--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_entry_photo_flags" CHECK (("visits"."entry_photo_id" IS NULL) = ("visits"."entry_without_photo" OR "visits"."entry_photo_deleted")
        AND NOT ("visits"."entry_without_photo" AND "visits"."entry_photo_deleted"));--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_exit_photo_flags" CHECK ((NOT "visits"."exit_photo_deleted" OR "visits"."exited_at" IS NOT NULL)
        AND NOT (COALESCE("visits"."exit_without_photo", false) AND "visits"."exit_photo_deleted"));
--> statement-breakpoint
-- ── Hand-written (drizzle cannot express these): specs/003-monitoring-search-history/data-model.md ──
-- monitoring_version: the dashboard `version` / ETag. Advanced once per statement that changes
-- visits or exit_without_entry_events, so an unchanged value means nothing relevant happened.
CREATE SEQUENCE monitoring_version;
--> statement-breakpoint
CREATE FUNCTION monitoring_version_bump() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM nextval('monitoring_version');
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER visits_monitoring_version
  AFTER INSERT OR UPDATE OR DELETE ON visits
  FOR EACH STATEMENT EXECUTE FUNCTION monitoring_version_bump();
--> statement-breakpoint
CREATE TRIGGER exit_without_entry_events_monitoring_version
  AFTER INSERT OR UPDATE OR DELETE ON exit_without_entry_events
  FOR EACH STATEMENT EXECUTE FUNCTION monitoring_version_bump();
--> statement-breakpoint
-- review_items are filled when a flagged fact is written. offline_clock_drift is produced by 005.
-- A visit is flagged « sans photo » once, whether it was the entry or the exit that lacked a photo.
CREATE FUNCTION review_items_from_visit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.entry_without_photo OR COALESCE(NEW.exit_without_photo, false))
     AND NOT EXISTS (SELECT 1 FROM review_items
                     WHERE visit_id = NEW.id AND type = 'visit_without_photo') THEN
    INSERT INTO review_items (type, visit_id) VALUES ('visit_without_photo', NEW.id);
  END IF;
  IF NEW.closed_on_reentry
     AND NOT EXISTS (SELECT 1 FROM review_items
                     WHERE visit_id = NEW.id AND type = 'closed_on_reentry') THEN
    INSERT INTO review_items (type, visit_id) VALUES ('closed_on_reentry', NEW.id);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER visits_review_items
  AFTER INSERT OR UPDATE OF exit_without_photo, closed_on_reentry ON visits
  FOR EACH ROW EXECUTE FUNCTION review_items_from_visit();
--> statement-breakpoint
CREATE FUNCTION review_items_from_vehicle() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.plate_nonstandard THEN
    INSERT INTO review_items (type, vehicle_id) VALUES ('nonstandard_plate', NEW.id);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER vehicles_review_items
  AFTER INSERT ON vehicles
  FOR EACH ROW EXECUTE FUNCTION review_items_from_vehicle();
--> statement-breakpoint
CREATE FUNCTION review_items_from_exit_event() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO review_items (type, event_id) VALUES ('exit_without_entry', NEW.id);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER exit_without_entry_events_review_items
  AFTER INSERT ON exit_without_entry_events
  FOR EACH ROW EXECUTE FUNCTION review_items_from_exit_event();
--> statement-breakpoint
CREATE FUNCTION review_items_from_quarantine() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO review_items (type, quarantine_id) VALUES ('sync_quarantined', NEW.id);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER quarantined_items_review_items
  AFTER INSERT ON quarantined_items
  FOR EACH ROW EXECUTE FUNCTION review_items_from_quarantine();
