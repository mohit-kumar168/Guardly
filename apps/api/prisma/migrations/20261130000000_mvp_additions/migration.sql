-- Migration: MVP Additions (additive only — no drops, no destructive changes)
-- Apply this to your Supabase project via the Supabase SQL editor or psql.

-- ---------------------------------------------------------------------------
-- New enum types
-- ---------------------------------------------------------------------------

CREATE TYPE "FamilyRole" AS ENUM ('OWNER', 'GUARDIAN', 'VIEWER');
CREATE TYPE "EnforcementTier" AS ENUM ('STANDARD', 'DEVICE_OWNER', 'SCREEN_TIME_CHILD', 'BROWSER_ONLY');
CREATE TYPE "CapabilityState" AS ENUM ('ACTIVE', 'PERMISSION_REQUIRED', 'DEGRADED', 'UNSUPPORTED');
CREATE TYPE "DeliveryStatus" AS ENUM ('APPLIED', 'PARTIAL', 'FAILED', 'SKIPPED_UNSUPPORTED');
CREATE TYPE "AttemptKind" AS ENUM ('APP', 'DOMAIN', 'SCHEDULE', 'LIMIT');
CREATE TYPE "AggKind" AS ENUM ('TOTAL', 'APP', 'CATEGORY', 'DOMAIN');
CREATE TYPE "UsageSource" AS ENUM ('DEVICE_APP', 'BROWSER_EXTENSION', 'DNS');
CREATE TYPE "VerificationTokenType" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');

-- ---------------------------------------------------------------------------
-- Extend existing enums (ADD VALUE IF NOT EXISTS is Postgres 9.1+)
-- ---------------------------------------------------------------------------

ALTER TYPE "DevicePlatform" ADD VALUE IF NOT EXISTS 'CHROME';
ALTER TYPE "DevicePlatform" ADD VALUE IF NOT EXISTS 'EDGE';
ALTER TYPE "DevicePlatform" ADD VALUE IF NOT EXISTS 'FIREFOX';
ALTER TYPE "RuleAction" ADD VALUE IF NOT EXISTS 'LIMIT';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'POLICY_UPDATED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'DEVICE_REVOKED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TAMPER_DETECTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'DEVICE_STALE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PASSWORD_RESET';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EMAIL_VERIFIED';

-- ---------------------------------------------------------------------------
-- Additive columns on existing tables
-- ---------------------------------------------------------------------------

-- sessions: token family for reuse-revocation + metadata
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "tokenFamily" UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "rotatedAt" TIMESTAMP(3);
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "userAgent" TEXT;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "ipAddress" TEXT;
CREATE INDEX IF NOT EXISTS "sessions_tokenFamily_idx" ON "sessions"("tokenFamily");
CREATE INDEX IF NOT EXISTS "sessions_expiresAt_idx" ON "sessions"("expiresAt");

-- users: optional profile fields
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "birthYear" INTEGER;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatarColor" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deletionRequestedAt" TIMESTAMP(3);

-- families: timezone + soft-delete marker
ALTER TABLE "families" ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'UTC';
ALTER TABLE "families" ADD COLUMN IF NOT EXISTS "deletionRequestedAt" TIMESTAMP(3);

-- invitations: role + who sent it
ALTER TABLE "invitations" ADD COLUMN IF NOT EXISTS "role" "FamilyRole" NOT NULL DEFAULT 'GUARDIAN';
ALTER TABLE "invitations" ADD COLUMN IF NOT EXISTS "invitedById" UUID;

-- devices: family scoping + enforcement + push + policy tracking
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "familyId" UUID;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "enforcementTier" "EnforcementTier" NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "manufacturer" TEXT;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "model" TEXT;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "desiredPolicyVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "appliedPolicyVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "lastAckAt" TIMESTAMP(3);
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "pushToken" TEXT;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "pushPlatform" TEXT;
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "timeOffsetMs" INTEGER;
CREATE INDEX IF NOT EXISTS "devices_familyId_status_idx" ON "devices"("familyId", "status");

-- policies: versioning + timezone + document blob
ALTER TABLE "policies" ADD COLUMN IF NOT EXISTS "currentVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "policies" ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'UTC';
ALTER TABLE "policies" ADD COLUMN IF NOT EXISTS "timezoneMode" TEXT NOT NULL DEFAULT 'fixed';
ALTER TABLE "policies" ADD COLUMN IF NOT EXISTS "dayResetTime" TEXT NOT NULL DEFAULT '00:00';
ALTER TABLE "policies" ADD COLUMN IF NOT EXISTS "document" JSONB;

-- notifications: family/child scope + dedup key
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "familyId" UUID;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "childId" UUID;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_dedupeKey_key" ON "notifications"("dedupeKey") WHERE "dedupeKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "notifications_familyId_createdAt_idx" ON "notifications"("familyId", "createdAt");

-- audit_logs: device actor + hashed UA
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "actorDeviceId" UUID;
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "userAgentHash" TEXT;
CREATE INDEX IF NOT EXISTS "audit_logs_actorDeviceId_createdAt_idx" ON "audit_logs"("actorDeviceId", "createdAt");

-- ---------------------------------------------------------------------------
-- New tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "family_members" (
  "id"        UUID        NOT NULL DEFAULT gen_random_uuid(),
  "familyId"  UUID        NOT NULL,
  "userId"    UUID        NOT NULL,
  "role"      "FamilyRole" NOT NULL DEFAULT 'GUARDIAN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "family_members_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "family_members_familyId_userId_key" UNIQUE ("familyId", "userId"),
  CONSTRAINT "family_members_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "family_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "family_members_userId_idx" ON "family_members"("userId");
CREATE INDEX IF NOT EXISTS "family_members_familyId_idx" ON "family_members"("familyId");

CREATE TABLE IF NOT EXISTS "verification_tokens" (
  "id"         UUID                    NOT NULL DEFAULT gen_random_uuid(),
  "userId"     UUID                    NOT NULL,
  "type"       "VerificationTokenType" NOT NULL,
  "tokenHash"  TEXT                    NOT NULL,
  "expiresAt"  TIMESTAMP(3)            NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt"  TIMESTAMP(3)            NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "verification_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "verification_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "verification_tokens_tokenHash_key" ON "verification_tokens"("tokenHash");
CREATE INDEX IF NOT EXISTS "verification_tokens_userId_type_idx" ON "verification_tokens"("userId", "type");
CREATE INDEX IF NOT EXISTS "verification_tokens_expiresAt_idx" ON "verification_tokens"("expiresAt");

CREATE TABLE IF NOT EXISTS "device_pairings" (
  "id"           UUID         NOT NULL DEFAULT gen_random_uuid(),
  "familyId"     UUID         NOT NULL,
  "childId"      UUID         NOT NULL,
  "codeHash"     TEXT         NOT NULL,
  "platformHint" TEXT,
  "expiresAt"    TIMESTAMP(3) NOT NULL,
  "consumedAt"   TIMESTAMP(3),
  "attempts"     INTEGER      NOT NULL DEFAULT 0,
  "maxAttempts"  INTEGER      NOT NULL DEFAULT 5,
  "createdById"  UUID,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "device_pairings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "device_pairings_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "device_pairings_codeHash_key" ON "device_pairings"("codeHash");
CREATE INDEX IF NOT EXISTS "device_pairings_familyId_childId_idx" ON "device_pairings"("familyId", "childId");
CREATE INDEX IF NOT EXISTS "device_pairings_expiresAt_idx" ON "device_pairings"("expiresAt");

CREATE TABLE IF NOT EXISTS "device_capabilities" (
  "id"             UUID             NOT NULL DEFAULT gen_random_uuid(),
  "deviceId"       UUID             NOT NULL,
  "key"            TEXT             NOT NULL,
  "state"          "CapabilityState" NOT NULL,
  "reason"         TEXT,
  "requiredAction" TEXT,
  "since"          TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "device_capabilities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "device_capabilities_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "device_capabilities_deviceId_key_key" ON "device_capabilities"("deviceId", "key");

CREATE TABLE IF NOT EXISTS "device_sessions" (
  "id"          UUID         NOT NULL DEFAULT gen_random_uuid(),
  "deviceId"    UUID         NOT NULL,
  "tokenHash"   TEXT         NOT NULL,
  "tokenFamily" UUID         NOT NULL DEFAULT gen_random_uuid(),
  "publicKey"   TEXT,
  "pushToken"   TEXT,
  "rotatedAt"   TIMESTAMP(3),
  "revokedAt"   TIMESTAMP(3),
  "expiresAt"   TIMESTAMP(3) NOT NULL,
  "lastUsedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "device_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "device_sessions_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "device_sessions_tokenHash_key" ON "device_sessions"("tokenHash");
CREATE INDEX IF NOT EXISTS "device_sessions_deviceId_idx" ON "device_sessions"("deviceId");
CREATE INDEX IF NOT EXISTS "device_sessions_tokenFamily_idx" ON "device_sessions"("tokenFamily");
CREATE INDEX IF NOT EXISTS "device_sessions_expiresAt_idx" ON "device_sessions"("expiresAt");

CREATE TABLE IF NOT EXISTS "device_heartbeats" (
  "id"         UUID         NOT NULL DEFAULT gen_random_uuid(),
  "deviceId"   UUID         NOT NULL,
  "at"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "batteryPct" INTEGER,
  "netType"    TEXT,
  "permissions" JSONB,
  "appVersion" TEXT,
  "deviceTime" TIMESTAMP(3),
  CONSTRAINT "device_heartbeats_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "device_heartbeats_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "device_heartbeats_deviceId_at_idx" ON "device_heartbeats"("deviceId", "at" DESC);
CREATE INDEX IF NOT EXISTS "device_heartbeats_at_idx" ON "device_heartbeats"("at");

CREATE TABLE IF NOT EXISTS "installed_apps" (
  "id"          UUID         NOT NULL DEFAULT gen_random_uuid(),
  "deviceId"    UUID         NOT NULL,
  "appId"       TEXT         NOT NULL,
  "label"       TEXT         NOT NULL,
  "versionName" TEXT,
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removedAt"   TIMESTAMP(3),
  CONSTRAINT "installed_apps_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "installed_apps_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "installed_apps_deviceId_appId_key" ON "installed_apps"("deviceId", "appId");

CREATE TABLE IF NOT EXISTS "policy_versions" (
  "id"          UUID         NOT NULL DEFAULT gen_random_uuid(),
  "policyId"    UUID         NOT NULL,
  "version"     INTEGER      NOT NULL,
  "document"    JSONB        NOT NULL,
  "createdById" UUID,
  "changeNote"  TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "policy_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "policy_versions_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "policies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "policy_versions_policyId_version_key" ON "policy_versions"("policyId", "version");
CREATE INDEX IF NOT EXISTS "policy_versions_policyId_idx" ON "policy_versions"("policyId");

CREATE TABLE IF NOT EXISTS "policy_deliveries" (
  "id"         UUID             NOT NULL DEFAULT gen_random_uuid(),
  "deviceId"   UUID             NOT NULL,
  "version"    INTEGER          NOT NULL,
  "status"     "DeliveryStatus" NOT NULL,
  "results"    JSONB,
  "appliedAt"  TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "policy_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "policy_deliveries_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "policy_deliveries_deviceId_receivedAt_idx" ON "policy_deliveries"("deviceId", "receivedAt" DESC);

CREATE TABLE IF NOT EXISTS "ingest_batches" (
  "id"               UUID         NOT NULL DEFAULT gen_random_uuid(),
  "deviceId"         UUID         NOT NULL,
  "batchId"          TEXT         NOT NULL,
  "receivedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sessionsCount"    INTEGER      NOT NULL DEFAULT 0,
  "visitsCount"      INTEGER      NOT NULL DEFAULT 0,
  "attemptsCount"    INTEGER      NOT NULL DEFAULT 0,
  "duplicatesCount"  INTEGER      NOT NULL DEFAULT 0,
  "rejected"         JSONB,
  "responseSnapshot" JSONB,
  CONSTRAINT "ingest_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ingest_batches_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ingest_batches_deviceId_batchId_key" ON "ingest_batches"("deviceId", "batchId");
CREATE INDEX IF NOT EXISTS "ingest_batches_receivedAt_idx" ON "ingest_batches"("receivedAt");

CREATE TABLE IF NOT EXISTS "app_usage_sessions" (
  "id"              UUID         NOT NULL DEFAULT gen_random_uuid(),
  "familyId"        UUID         NOT NULL,
  "childId"         UUID         NOT NULL,
  "deviceId"        UUID         NOT NULL,
  "appKey"          TEXT         NOT NULL,
  "appName"         TEXT,
  "clientSessionId" TEXT         NOT NULL,
  "startedAt"       TIMESTAMP(3) NOT NULL,
  "endedAt"         TIMESTAMP(3) NOT NULL,
  "durationSec"     INTEGER      NOT NULL,
  "source"          "UsageSource" NOT NULL DEFAULT 'DEVICE_APP',
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "app_usage_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "app_usage_sessions_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "app_usage_sessions_deviceId_clientSessionId_key" ON "app_usage_sessions"("deviceId", "clientSessionId");
CREATE INDEX IF NOT EXISTS "app_usage_sessions_childId_startedAt_idx" ON "app_usage_sessions"("childId", "startedAt");
CREATE INDEX IF NOT EXISTS "app_usage_sessions_deviceId_startedAt_idx" ON "app_usage_sessions"("deviceId", "startedAt");
CREATE INDEX IF NOT EXISTS "app_usage_sessions_familyId_startedAt_idx" ON "app_usage_sessions"("familyId", "startedAt");

CREATE TABLE IF NOT EXISTS "website_visits" (
  "id"            UUID          NOT NULL DEFAULT gen_random_uuid(),
  "familyId"      UUID          NOT NULL,
  "childId"       UUID          NOT NULL,
  "deviceId"      UUID          NOT NULL,
  "domain"        TEXT          NOT NULL,
  "visitedAt"     TIMESTAMP(3)  NOT NULL,
  "activeSec"     INTEGER,
  "source"        "UsageSource" NOT NULL,
  "blocked"       BOOLEAN       NOT NULL DEFAULT false,
  "clientEventId" TEXT          NOT NULL,
  "createdAt"     TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "website_visits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_visits_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "website_visits_deviceId_clientEventId_key" ON "website_visits"("deviceId", "clientEventId");
CREATE INDEX IF NOT EXISTS "website_visits_childId_visitedAt_idx" ON "website_visits"("childId", "visitedAt");
CREATE INDEX IF NOT EXISTS "website_visits_childId_domain_idx" ON "website_visits"("childId", "domain");

CREATE TABLE IF NOT EXISTS "blocked_attempts" (
  "id"            UUID          NOT NULL DEFAULT gen_random_uuid(),
  "familyId"      UUID          NOT NULL,
  "childId"       UUID          NOT NULL,
  "deviceId"      UUID          NOT NULL,
  "kind"          "AttemptKind" NOT NULL,
  "subject"       TEXT          NOT NULL,
  "reason"        TEXT          NOT NULL,
  "occurredAt"    TIMESTAMP(3)  NOT NULL,
  "clientEventId" TEXT          NOT NULL,
  "createdAt"     TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "blocked_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "blocked_attempts_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "blocked_attempts_deviceId_clientEventId_key" ON "blocked_attempts"("deviceId", "clientEventId");
CREATE INDEX IF NOT EXISTS "blocked_attempts_childId_occurredAt_idx" ON "blocked_attempts"("childId", "occurredAt");

CREATE TABLE IF NOT EXISTS "usage_daily_aggregates" (
  "id"              UUID          NOT NULL DEFAULT gen_random_uuid(),
  "familyId"        UUID          NOT NULL,
  "childId"         UUID          NOT NULL,
  "deviceId"        UUID          NOT NULL,
  "localDate"       DATE          NOT NULL,
  "kind"            "AggKind"     NOT NULL,
  "subjectKey"      TEXT          NOT NULL DEFAULT '',
  "source"          "UsageSource" NOT NULL DEFAULT 'DEVICE_APP',
  "seconds"         INTEGER       NOT NULL DEFAULT 0,
  "sessionCount"    INTEGER       NOT NULL DEFAULT 0,
  "blockedAttempts" INTEGER       NOT NULL DEFAULT 0,
  "updatedAt"       TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "usage_daily_aggregates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "usage_daily_aggregates_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "usage_daily_aggregates_deviceId_localDate_kind_subjectKey_source_key"
  ON "usage_daily_aggregates"("deviceId", "localDate", "kind", "subjectKey", "source");
CREATE INDEX IF NOT EXISTS "usage_daily_aggregates_childId_localDate_idx" ON "usage_daily_aggregates"("childId", "localDate");
CREATE INDEX IF NOT EXISTS "usage_daily_aggregates_familyId_localDate_idx" ON "usage_daily_aggregates"("familyId", "localDate");

CREATE TABLE IF NOT EXISTS "push_tokens" (
  "id"         UUID         NOT NULL DEFAULT gen_random_uuid(),
  "userId"     UUID         NOT NULL,
  "platform"   TEXT         NOT NULL,
  "token"      TEXT         NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "push_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "push_tokens_token_key" ON "push_tokens"("token");
CREATE INDEX IF NOT EXISTS "push_tokens_userId_idx" ON "push_tokens"("userId");
