ALTER TABLE "review_items" DROP CONSTRAINT "review_items_reference_matches_type";--> statement-breakpoint
CREATE INDEX "sessions_device_guard_created" ON "sessions" USING btree ("device_id","guard_id","created_at");--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_reference_matches_type" CHECK (num_nonnulls("review_items"."visit_id", "review_items"."vehicle_id", "review_items"."event_id", "review_items"."quarantine_id") = 1 AND CASE "review_items"."type"
        WHEN 'visit_without_photo' THEN "review_items"."visit_id" IS NOT NULL
        WHEN 'closed_on_reentry' THEN "review_items"."visit_id" IS NOT NULL
        WHEN 'offline_clock_drift' THEN num_nonnulls("review_items"."visit_id", "review_items"."event_id", "review_items"."quarantine_id") = 1
        WHEN 'exit_without_entry' THEN "review_items"."event_id" IS NOT NULL
        WHEN 'nonstandard_plate' THEN "review_items"."vehicle_id" IS NOT NULL
        WHEN 'sync_quarantined' THEN "review_items"."quarantine_id" IS NOT NULL
      END);