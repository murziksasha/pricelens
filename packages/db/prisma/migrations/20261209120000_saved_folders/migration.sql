-- FR-SAVE-001..006: private per-user folders of saved listings (ADR-0007).
-- Additive only: two new tables, existing data is untouched.

-- CreateTable
CREATE TABLE "saved_folders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_folders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_links" (
    "id" UUID NOT NULL,
    "folder_id" UUID NOT NULL,
    "listing_id" UUID,
    "url" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "saved_folders_user_id_name_key" ON "saved_folders"("user_id", "name");

-- CreateIndex
CREATE INDEX "saved_links_listing_id_idx" ON "saved_links"("listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "saved_links_folder_id_url_key" ON "saved_links"("folder_id", "url");

-- AddForeignKey
ALTER TABLE "saved_folders" ADD CONSTRAINT "saved_folders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_links" ADD CONSTRAINT "saved_links_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "saved_folders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_links" ADD CONSTRAINT "saved_links_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

