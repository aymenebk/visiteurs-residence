ALTER TYPE "public"."audit_actor_role" ADD VALUE 'system';--> statement-breakpoint
ALTER TABLE "guards" ADD COLUMN "deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "restricted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "blocs" ADD CONSTRAINT "blocs_phone_format" CHECK ("blocs"."representative_phone" IS NULL OR "blocs"."representative_phone" ~ '^\+?[0-9]{8,15}$');--> statement-breakpoint
ALTER TABLE "blocs" ADD CONSTRAINT "blocs_name_length" CHECK ("blocs"."representative_name" IS NULL OR length("blocs"."representative_name") <= 80);--> statement-breakpoint
ALTER TABLE "guards" ADD CONSTRAINT "guards_identifier_format" CHECK ("guards"."identifier" ~ '^[a-z0-9._-]{1,32}$');--> statement-breakpoint
ALTER TABLE "guards" ADD CONSTRAINT "guards_deactivated_at_iff_inactive" CHECK ("guards"."active" = ("guards"."deactivated_at" IS NULL));
--> statement-breakpoint
-- ── Hand-written: specs/004-account-admin-contacts/research.md D-1 ──────────────────────────────
-- At most 10 active guards (CDC §10), enforced by the database for every code path. The advisory
-- lock serializes guard activations, so two concurrent creations at 9 active cannot both succeed
-- (READ COMMITTED would otherwise let both count 9). The count runs after the lock is held, so it
-- sees every activation committed before it. The API maps this error to 409 ACTIVE_GUARD_LIMIT.
CREATE FUNCTION guards_active_limit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.active THEN
    PERFORM pg_advisory_xact_lock(4004001);
    IF (SELECT count(*) FROM guards WHERE active AND id <> NEW.id) >= 10 THEN
      RAISE EXCEPTION 'ACTIVE_GUARD_LIMIT'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'guards_active_limit';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER guards_active_limit
  BEFORE INSERT OR UPDATE OF active ON guards
  FOR EACH ROW EXECUTE FUNCTION guards_active_limit();
