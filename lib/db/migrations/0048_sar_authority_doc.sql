ALTER TABLE "sar_orgs" ADD COLUMN "authority_doc_url" text;--> statement-breakpoint
-- The preview demo patrol (lib/preview-demo.ts, fixed id) was seeded approved
-- before this field existed, and the seed never updates a row. Give it the
-- placeholder the seed now writes, so preview databases migrate. No real org
-- has this id: on production this updates nothing.
UPDATE "sar_orgs" SET "authority_doc_url" = 'https://example.invalid/preview-demo-authority.pdf'
  WHERE "id" = 'd0000000-0000-4000-8000-0000000000a2';--> statement-breakpoint
-- Whether an org's status is final (rejected or withdrawn). Compares the
-- status as text: 'withdrawn' was added by ADD VALUE (0020), and a fresh
-- database applies every migration in one transaction, where Postgres refuses
-- an enum literal added in it (55P04; 0025 does the same). IMMUTABLE holds as
-- long as these labels are never renamed.
CREATE FUNCTION "sar_org_status_final"(s "sar_org_status") RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT s::text IN ('rejected', 'withdrawn') $$;--> statement-breakpoint
ALTER TABLE "sar_orgs" ADD CONSTRAINT "sar_orgs_authority_when_required" CHECK ("sar_orgs"."is_drill" OR "sar_orgs"."authority_doc_url" IS NOT NULL OR sar_org_status_final("sar_orgs"."status") OR NOT ("sar_orgs"."operating_status" IN ('county_sar', 'state_sar') OR "sar_orgs"."org_type" = 'ski_patrol'));