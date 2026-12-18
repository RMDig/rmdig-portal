CREATE TABLE "sar_agreement_acceptances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid,
	"signer_name" text NOT NULL,
	"signer_title" text NOT NULL,
	"agreement_version" integer NOT NULL,
	"schedule_a" jsonb NOT NULL,
	"text_sha256" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sar_agreement_acceptances_signer" CHECK (length(btrim("sar_agreement_acceptances"."signer_name")) > 0 AND length(btrim("sar_agreement_acceptances"."signer_title")) > 0),
	CONSTRAINT "sar_agreement_acceptances_sha256" CHECK ("sar_agreement_acceptances"."text_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "sar_agreement_acceptances_version" CHECK ("sar_agreement_acceptances"."agreement_version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "sar_agreement_acceptances" ADD CONSTRAINT "sar_agreement_acceptances_org_id_sar_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."sar_orgs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sar_agreement_acceptances" ADD CONSTRAINT "sar_agreement_acceptances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sar_agreement_acceptances_org_idx" ON "sar_agreement_acceptances" USING btree ("org_id","accepted_at");--> statement-breakpoint
-- An acceptance is a record (AvServ plan 81 §4): never deleted or changed. An
-- account deletion may still null the signer's account (ON DELETE SET NULL);
-- the typed name and title stay as the team's record.
CREATE FUNCTION sar_agreement_acceptances_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sar_agreement_acceptances rows are never deleted (acceptance %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.org_id IS DISTINCT FROM OLD.org_id
     OR NEW.signer_name IS DISTINCT FROM OLD.signer_name OR NEW.signer_title IS DISTINCT FROM OLD.signer_title
     OR NEW.agreement_version IS DISTINCT FROM OLD.agreement_version OR NEW.schedule_a IS DISTINCT FROM OLD.schedule_a
     OR NEW.text_sha256 IS DISTINCT FROM OLD.text_sha256 OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
     OR (NEW.user_id IS DISTINCT FROM OLD.user_id AND NEW.user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'an Agreement acceptance never changes (acceptance %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sar_agreement_acceptances_guard BEFORE UPDATE OR DELETE ON sar_agreement_acceptances
  FOR EACH ROW EXECUTE FUNCTION sar_agreement_acceptances_guard();
