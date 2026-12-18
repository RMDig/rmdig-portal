CREATE TYPE "public"."legal_hold_kind" AS ENUM('retention', 'erasure');--> statement-breakpoint
CREATE TYPE "public"."proof_deletion_reason" AS ENUM('rejected', 'agreement_ended');--> statement-breakpoint
CREATE TYPE "public"."proof_file" AS ENUM('organization', 'authority');--> statement-breakpoint
CREATE TABLE "sar_legal_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" "legal_hold_kind" NOT NULL,
	"reason" text NOT NULL,
	"set_by_user_id" uuid,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	"released_by_user_id" uuid,
	"release_reason" text,
	CONSTRAINT "sar_legal_holds_reason" CHECK (length(btrim("sar_legal_holds"."reason")) > 0),
	CONSTRAINT "sar_legal_holds_release_whole" CHECK (("sar_legal_holds"."released_at" IS NULL) = ("sar_legal_holds"."release_reason" IS NULL) AND ("sar_legal_holds"."release_reason" IS NULL OR length(btrim("sar_legal_holds"."release_reason")) > 0))
);
--> statement-breakpoint
CREATE TABLE "sar_proof_deletions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"file" "proof_file" NOT NULL,
	"reason" "proof_deletion_reason" NOT NULL,
	"clock_started_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sar_orgs" DROP CONSTRAINT "sar_orgs_proof_unless_drill";--> statement-breakpoint
ALTER TABLE "sar_orgs" ADD COLUMN "proof_deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sar_orgs" ADD COLUMN "proof_delete_failing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sar_orgs" ADD COLUMN "proof_delete_failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sar_legal_holds" ADD CONSTRAINT "sar_legal_holds_org_id_sar_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."sar_orgs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sar_legal_holds" ADD CONSTRAINT "sar_legal_holds_set_by_user_id_users_id_fk" FOREIGN KEY ("set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sar_legal_holds" ADD CONSTRAINT "sar_legal_holds_released_by_user_id_users_id_fk" FOREIGN KEY ("released_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sar_proof_deletions" ADD CONSTRAINT "sar_proof_deletions_org_id_sar_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."sar_orgs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sar_legal_holds_one_open" ON "sar_legal_holds" USING btree ("org_id","kind") WHERE released_at IS NULL;--> statement-breakpoint
CREATE INDEX "sar_legal_holds_org_idx" ON "sar_legal_holds" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "sar_proof_deletions_org_idx" ON "sar_proof_deletions" USING btree ("org_id");--> statement-breakpoint
ALTER TABLE "sar_orgs" ADD CONSTRAINT "sar_orgs_proof_deleted_whole" CHECK ("sar_orgs"."proof_deleted_at" IS NULL OR ("sar_orgs"."proof_doc_url" IS NULL AND "sar_orgs"."authority_doc_url" IS NULL));--> statement-breakpoint
ALTER TABLE "sar_orgs" ADD CONSTRAINT "sar_orgs_proof_unless_drill" CHECK ("sar_orgs"."is_drill" OR "sar_orgs"."proof_doc_url" IS NOT NULL OR "sar_orgs"."proof_deleted_at" IS NOT NULL);--> statement-breakpoint
-- A legal hold is a record (plan 81 D4): never deleted, and after insert only
-- its release is written, once. An account deletion may still null who set or
-- released it (ON DELETE SET NULL), as on every other staff record.
CREATE FUNCTION sar_legal_holds_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sar_legal_holds rows are never deleted (hold %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.set_at IS DISTINCT FROM OLD.set_at
     OR (NEW.set_by_user_id IS DISTINCT FROM OLD.set_by_user_id AND NEW.set_by_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'a legal hold''s setting never changes; release it and set a new one (hold %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.released_at IS NOT NULL
     AND (NEW.released_at IS DISTINCT FROM OLD.released_at OR NEW.release_reason IS DISTINCT FROM OLD.release_reason
          OR (NEW.released_by_user_id IS DISTINCT FROM OLD.released_by_user_id AND NEW.released_by_user_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'a released legal hold stays released as recorded (hold %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sar_legal_holds_guard BEFORE UPDATE OR DELETE ON sar_legal_holds
  FOR EACH ROW EXECUTE FUNCTION sar_legal_holds_guard();
--> statement-breakpoint
-- The record of each deleted proof file is append-only.
CREATE FUNCTION sar_proof_deletions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'sar_proof_deletions is append-only (row %)', OLD.id
    USING ERRCODE = 'check_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER sar_proof_deletions_append_only BEFORE UPDATE OR DELETE ON sar_proof_deletions
  FOR EACH ROW EXECUTE FUNCTION sar_proof_deletions_append_only();
