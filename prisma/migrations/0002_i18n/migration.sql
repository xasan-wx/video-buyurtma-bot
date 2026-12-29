-- Til tanlash, admin nomlarining tarjimalari va buyurtma holat xabari
ALTER TABLE "User" ADD COLUMN "lang" TEXT;
ALTER TABLE "VideoType" ADD COLUMN "i18n" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Language" ADD COLUMN "i18n" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Order" ADD COLUMN "botMessageId" INTEGER;

-- Boshlang'ich ovoz tillarining tarjimalari (admin o'zgartirmagan nomlar uchun)
UPDATE "Language" SET "i18n" = '{"ru":{"name":"Узбекский"},"en":{"name":"Uzbek"}}' WHERE "name" IN ('O''zbek', 'O''zbekcha', 'O''zbek tili');
UPDATE "Language" SET "i18n" = '{"ru":{"name":"Русский"},"en":{"name":"Russian"}}' WHERE "name" IN ('Rus', 'Ruscha', 'Rus tili');
UPDATE "Language" SET "i18n" = '{"ru":{"name":"Английский"},"en":{"name":"English"}}' WHERE "name" IN ('Ingliz', 'Inglizcha', 'Ingliz tili');
