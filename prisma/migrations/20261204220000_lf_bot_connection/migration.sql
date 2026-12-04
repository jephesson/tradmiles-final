-- CreateTable
CREATE TABLE "LfBotConnection" (
    "id" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "cookiesEnc" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OK',
    "connectedByLogin" TEXT,
    "connectedAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastToggleByLogin" TEXT,
    "lastToggleAt" TIMESTAMP(3),
    "lastToggleTo" BOOLEAN,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LfBotConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LfBotConnection_team_key" ON "LfBotConnection"("team");
