-- Til tanlash, admin nomlarining tarjimalari va buyurtma holat xabari
ALTER TABLE "User" ADD COLUMN "lang" TEXT;
ALTER TABLE "VideoType" ADD COLUMN "i18n" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Language" ADD COLUMN "i18n" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Order" ADD COLUMN "botMessageId" INTEGER;
