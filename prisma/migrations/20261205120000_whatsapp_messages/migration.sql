-- CreateTable
CREATE TABLE IF NOT EXISTS "WhatsAppChat" (
    "id" TEXT NOT NULL,
    "waId" TEXT NOT NULL,
    "replyTo" TEXT NOT NULL,
    "name" TEXT,
    "cedenteId" TEXT,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMessagePreview" TEXT,
    "lastInboundAt" TIMESTAMP(3),
    "unread" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WhatsAppMessage" (
    "id" TEXT NOT NULL,
    "chatId" TEXT,
    "direction" TEXT NOT NULL DEFAULT 'OUT',
    "to" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'template',
    "body" TEXT,
    "template" TEXT,
    "mediaId" TEXT,
    "mediaMime" TEXT,
    "mediaFilename" TEXT,
    "refType" TEXT,
    "refId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "wamid" TEXT,
    "error" TEXT,
    "sentByLogin" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppChat_waId_key" ON "WhatsAppChat"("waId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppChat_lastMessageAt_idx" ON "WhatsAppChat"("lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppMessage_wamid_key" ON "WhatsAppMessage"("wamid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_chatId_createdAt_idx" ON "WhatsAppMessage"("chatId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_refType_refId_idx" ON "WhatsAppMessage"("refType", "refId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_createdAt_idx" ON "WhatsAppMessage"("createdAt");

-- AddForeignKey (a tabela de cedentes se chama "cedentes"; idempotente porque a 1ª tentativa parou aqui)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WhatsAppChat_cedenteId_fkey') THEN
    ALTER TABLE "WhatsAppChat" ADD CONSTRAINT "WhatsAppChat_cedenteId_fkey" FOREIGN KEY ("cedenteId") REFERENCES "cedentes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WhatsAppMessage_chatId_fkey') THEN
    ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WhatsAppChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
