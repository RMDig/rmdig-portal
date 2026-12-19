CREATE TABLE "sar_application_declarations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid,
	"occasion" text NOT NULL,
	"applicant_role" text NOT NULL,
	"declaration_version" integer NOT NULL,
	"declaration_text" text NOT NULL,
	"declared_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sar_application_declarations_occasion" CHECK ("sar_application_declarations"."occasion" IN ('submitted', 'resubmitted')),
	CONSTRAINT "sar_application_declarations_role" CHECK (length(btrim("sar_application_declarations"."applicant_role")) > 0),
	CONSTRAINT "sar_application_declarations_text" CHECK (length(btrim("sar_application_declarations"."declaration_text")) > 0),
	CONSTRAINT "sar_application_declarations_version" CHECK ("sar_application_declarations"."declaration_version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "sar_application_declarations" ADD CONSTRAINT "sar_application_declarations_org_id_sar_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."sar_orgs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sar_application_declarations" ADD CONSTRAINT "sar_application_declarations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sar_application_declarations_org_idx" ON "sar_application_declarations" USING btree ("org_id","declared_at");--> statement-breakpoint
-- A declaration is a record (AvServ plan 81, Application Part 4): kept as long
-- as the org's record, never deleted or changed. An account deletion may still
-- null the applicant's account (ON DELETE SET NULL).
CREATE FUNCTION sar_application_declarations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sar_application_declarations rows are never deleted (declaration %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.org_id IS DISTINCT FROM OLD.org_id
     OR NEW.occasion IS DISTINCT FROM OLD.occasion OR NEW.applicant_role IS DISTINCT FROM OLD.applicant_role
     OR NEW.declaration_version IS DISTINCT FROM OLD.declaration_version
     OR NEW.declaration_text IS DISTINCT FROM OLD.declaration_text OR NEW.declared_at IS DISTINCT FROM OLD.declared_at
     OR (NEW.user_id IS DISTINCT FROM OLD.user_id AND NEW.user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'an application declaration never changes (declaration %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sar_application_declarations_guard BEFORE UPDATE OR DELETE ON sar_application_declarations
  FOR EACH ROW EXECUTE FUNCTION sar_application_declarations_guard();
