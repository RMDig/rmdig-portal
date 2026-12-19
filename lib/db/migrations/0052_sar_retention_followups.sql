ALTER TYPE "public"."proof_deletion_reason" ADD VALUE 'replaced';--> statement-breakpoint
CREATE TABLE "sar_erasure_held_copies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"copy_key" text NOT NULL,
	"kept_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "sar_erasure_held_copies_kind" CHECK ("sar_erasure_held_copies"."kind" IN ('alert', 'acceptance'))
);
--> statement-breakpoint
CREATE TABLE "sar_replaced_proof_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"file" "proof_file" NOT NULL,
	"url" text NOT NULL,
	"replaced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"delete_failing_since" timestamp with time zone,
	"delete_failures" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sar_erasure_held_copies" ADD CONSTRAINT "sar_erasure_held_copies_request_id_deletion_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."deletion_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sar_erasure_held_copies" ADD CONSTRAINT "sar_erasure_held_copies_org_id_sar_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."sar_orgs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sar_replaced_proof_files" ADD CONSTRAINT "sar_replaced_proof_files_org_id_sar_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."sar_orgs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sar_erasure_held_copies_key" ON "sar_erasure_held_copies" USING btree ("request_id","org_id","kind","copy_key");--> statement-breakpoint
CREATE INDEX "sar_erasure_held_copies_pending_idx" ON "sar_erasure_held_copies" USING btree ("org_id") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "sar_replaced_proof_files_pending_idx" ON "sar_replaced_proof_files" USING btree ("replaced_at") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "sar_replaced_proof_files_org_idx" ON "sar_replaced_proof_files" USING btree ("org_id");--> statement-breakpoint
-- A proof file URL changing to another records the old file for deletion
-- (sar_replaced_proof_files in the schema). A change to NULL is the retention
-- job clearing a deleted file, and a change from NULL is a first upload:
-- neither leaves a file behind.
CREATE FUNCTION sar_orgs_record_replaced_proof() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.proof_doc_url IS NOT NULL AND NEW.proof_doc_url IS NOT NULL AND NEW.proof_doc_url <> OLD.proof_doc_url THEN
    INSERT INTO sar_replaced_proof_files (org_id, file, url) VALUES (OLD.id, 'organization', OLD.proof_doc_url);
  END IF;
  IF OLD.authority_doc_url IS NOT NULL AND NEW.authority_doc_url IS NOT NULL AND NEW.authority_doc_url <> OLD.authority_doc_url THEN
    INSERT INTO sar_replaced_proof_files (org_id, file, url) VALUES (OLD.id, 'authority', OLD.authority_doc_url);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER sar_orgs_record_replaced_proof AFTER UPDATE OF proof_doc_url, authority_doc_url ON sar_orgs
  FOR EACH ROW EXECUTE FUNCTION sar_orgs_record_replaced_proof();
--> statement-breakpoint
-- A replaced file's row is the record of it: never deleted, and only the
-- deletion bookkeeping changes. deleted_at is set once.
CREATE FUNCTION sar_replaced_proof_files_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sar_replaced_proof_files rows are never deleted (row %)', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.org_id <> OLD.org_id OR NEW.file <> OLD.file OR NEW.url <> OLD.url
     OR NEW.replaced_at <> OLD.replaced_at OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at) THEN
    RAISE EXCEPTION 'only the deletion bookkeeping of sar_replaced_proof_files changes, and deleted_at once (row %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sar_replaced_proof_files_guard BEFORE UPDATE OR DELETE ON sar_replaced_proof_files
  FOR EACH ROW EXECUTE FUNCTION sar_replaced_proof_files_guard();
--> statement-breakpoint
-- A held copy's row is the record of what the hold kept and when it went:
-- never deleted, and only deleted_at is ever set, once.
CREATE FUNCTION sar_erasure_held_copies_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sar_erasure_held_copies rows are never deleted (row %)', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.request_id <> OLD.request_id OR NEW.org_id <> OLD.org_id OR NEW.kind <> OLD.kind
     OR NEW.copy_key <> OLD.copy_key OR NEW.kept_at <> OLD.kept_at OR OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL THEN
    RAISE EXCEPTION 'only deleted_at of sar_erasure_held_copies is set, once (row %)', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sar_erasure_held_copies_guard BEFORE UPDATE OR DELETE ON sar_erasure_held_copies
  FOR EACH ROW EXECUTE FUNCTION sar_erasure_held_copies_guard();
