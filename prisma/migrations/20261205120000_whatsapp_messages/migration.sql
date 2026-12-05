-- CreateTable
CREATE TABLE "WhatsAppChat" (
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
CREATE TABLE "WhatsAppMessage" (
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
CREATE UNIQUE INDEX "WhatsAppChat_waId_key" ON "WhatsAppChat"("waId");

-- CreateIndex
CREATE INDEX "WhatsAppChat_lastMessageAt_idx" ON "WhatsAppChat"("lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_wamid_key" ON "WhatsAppMessage"("wamid");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_chatId_createdAt_idx" ON "WhatsAppMessage"("chatId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_refType_refId_idx" ON "WhatsAppMessage"("refType", "refId");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_createdAt_idx" ON "WhatsAppMessage"("createdAt");

-- AddForeignKey
ALTER TABLE "WhatsAppChat" ADD CONSTRAINT "WhatsAppChat_cedenteId_fkey" FOREIGN KEY ("cedenteId") REFERENCES "Cedente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WhatsAppChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
