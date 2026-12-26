-- CreateTable
CREATE TABLE "builder_change_requests" (
    "id" TEXT NOT NULL,
    "builderId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "builder_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "builder_change_requests_builderId_status_idx" ON "builder_change_requests"("builderId", "status");

-- CreateIndex
CREATE INDEX "builder_change_requests_projectId_idx" ON "builder_change_requests"("projectId");
