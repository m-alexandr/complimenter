-- Deep-link login through the Telegram bot (`/start <code>`).
--
-- The Login Widget needs a domain registered in BotFather over HTTPS, which
-- localhost can never be. This table backs the fallback: the browser shows a
-- short code, the user sends it to the bot, the bot binds the Telegram identity
-- and the browser polls until the code is confirmed.
--
-- Lives in its own table rather than reusing `tg_connect_codes`, because a login
-- code mints a session while a connect code attaches a delivery channel, and the
-- two have different lifetimes.

-- CreateTable
CREATE TABLE "tg_login_codes" (
    "code" TEXT NOT NULL,
    "user_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "used_at" TIMESTAMPTZ(6),

    CONSTRAINT "tg_login_codes_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE INDEX "tg_login_codes_expires_at_idx" ON "tg_login_codes"("expires_at");

-- AddForeignKey
ALTER TABLE "tg_login_codes" ADD CONSTRAINT "tg_login_codes_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
