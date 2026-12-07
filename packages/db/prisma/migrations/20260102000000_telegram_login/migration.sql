-- Telegram Login replaces the Google Login stub.
--
-- `users.tg_id` holds the Telegram user id as text (64-bit ids do not survive a
-- JSON number round-trip), `tg_username` mirrors the (mutable) @username for
-- display only. `google_sub` and `email` become nullable because Telegram never
-- gives us an email address.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "tg_id" TEXT,
ADD COLUMN     "tg_username" TEXT,
ALTER COLUMN "google_sub" DROP NOT NULL,
ALTER COLUMN "email" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "users_tg_id_key" ON "users"("tg_id");
