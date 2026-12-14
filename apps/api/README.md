# Guardly API

Bun, Express, Zod and Prisma over PostgreSQL. [API reference](../../docs/API.md).

[Implementation notes](IMPLEMENTATION_NOTES.md) · [Manual testing guide](TESTING.md)

## Run locally

1. Install the workspace dependencies with `bun install` from the repository root.
2. In `apps/api`, set the environment variables from `.env.example`. Keep any existing `.env` and update only the settings you need. Generate separate JWT secrets with `openssl rand -hex 32`. Use `DATABASE_URL` for the runtime connection and `DIRECT_URL` for Prisma migration commands.
3. Generate the client, review the migration status, then start the API.

   ```sh
   bunx prisma validate --config prisma7.config.ts
   bunx prisma generate --config prisma7.config.ts
   bunx prisma migrate status --config prisma7.config.ts
   bun run dev
   ```

Apply pending migrations with `bunx prisma migrate deploy --config prisma7.config.ts` after reviewing the target and migration status. Older Supabase deployments may have only the initial migration. Preserve the migration history. The new migrations backfill legacy owners, scope aggregation keys by child, and publish a new policy revision for affected adult-category policies. The latter keeps manual rules and immutable historical versions. The Prisma schema also declares the PostgreSQL-generated UUID defaults already installed by the earlier additive migration. The aggregate migration builds a replacement index before dropping the old index. Run it during a low-write window if the table is large.

Deploy with `NODE_ENV=production bun run start`. Production needs a persistent Ed25519 signing key. Generate a PKCS#8 key using `openssl genpkey -algorithm ED25519` and supply its PEM via the secret store. To change keys, plan how clients will obtain and trust the new key before deployment. Development without that setting uses a process-local key. Set exact browser origins and leave `TRUST_PROXY_HOPS=0` for direct connections. Configure proxy hops only when the deployment controls all paths to the API.

## Test

Type-check with `bun run typecheck`. Run the default suite with `NODE_ENV=test bun test` using the required environment settings. The PostgreSQL workflow suite runs only when both database variables point to the same local database named `guardly_test`. Create that database in a dedicated local test instance, then run:

```sh
export NODE_ENV=test
export DATABASE_URL=postgresql://localhost:5432/guardly_test
export DIRECT_URL="$DATABASE_URL"
export GUARDLY_TEST_DATABASE_URL="$DATABASE_URL"
export JWT_ACCESS_SECRET="$(openssl rand -hex 32)"
export JWT_REFRESH_SECRET="$(openssl rand -hex 32)"
bunx prisma migrate deploy --config prisma7.config.ts
bun test
```

The workflow tests insert isolated fixture rows. Use a disposable test database. A production bundle can be checked with `bun build src/index.ts --target bun --packages external --outdir /tmp/guardly-api-build`.

## Integrations and deployment boundaries

- Set `RESEND_API_KEY` and a verified `EMAIL_FROM` to deliver invitations, verification, and recovery tokens. For local development without a provider, set `EMAIL_LOG_PREVIEW=true` to print email contents (including tokens) to API logs; this setting is rejected outside development and does not send email. [Resend API](https://resend.com/docs/api-reference/emails/send-email)
- Set `FCM_PROJECT_ID` and `FCM_SERVICE_ACCOUNT_JSON` to send FCM data messages. The app still has an in-app inbox and device polling. A direct APNs provider and parent WebSocket channel are pending. [FCM HTTP v1](https://firebase.google.com/docs/cloud-messaging/send/v1-api)
- Rate limiting is process-local. An edge limit is needed to enforce a global quota on multi-replica deployments. Retention and stale-device jobs run in the API process. Stale-device transitions are claimed atomically, and retention deletes are repeatable.
- Client policy enforcement, platform permissions, notification receipt, ownership reassignment behavior on installed clients, and offline key rollover require device testing. Android DNS filtering and browser filtering remain subject to the Phase 0 platform limits. iOS activity export and screenshots are outside this backend scope.
- Usage aggregates are updated in the batch transaction. Daily and weekly totals sum accepted device foreground samples in the family time zone. Hourly rows are available for new ingests. Website duration is reported separately. The older daily usage tables and historic raw rows are retained. They have no automatic analytics backfill.
