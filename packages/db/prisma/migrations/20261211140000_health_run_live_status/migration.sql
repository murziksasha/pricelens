-- FR-REL-006 live health-run progress
ALTER TABLE "health_runs" ADD COLUMN "site_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
ALTER TABLE "health_runs" ADD COLUMN "current_site_id" UUID;
ALTER TABLE "health_runs" ADD COLUMN "current_site_started_at" TIMESTAMP(3);
ALTER TABLE "health_runs" ADD COLUMN "error" TEXT;
