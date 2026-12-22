# Guardly parent dashboard

## Start the dashboard and API

From the repository root, with the existing `apps/api/.env` configured:

```sh
docker compose up --build -d api dashboard
```

Open `http://localhost:3000`. Set `GUARDLY_DASHBOARD_PORT` before starting Compose to change the host port. The API allowlist defaults to `http://localhost:3000` and `http://localhost:5173`. Set `CORS_ORIGINS` in `apps/api/.env` when you use a different origin. It is a comma-separated list of exact browser origins. After editing it, recreate the API container with `docker compose up -d --force-recreate api`. For example, `http://127.0.0.1:3000` counts as a different origin. Compose sends dashboard API requests to the API service at `http://api:8000`.

For local development, run `bun install` from the repository root, start the API, then run `bun run --cwd apps/dashboard dev`. The dashboard defaults to API upstream `http://127.0.0.1:8001`. Set `GUARDLY_API_URL` to the actual API origin, for example `http://127.0.0.1:8000`. Set `DASHBOARD_PORT` to change the local web port. For a production build run `bun run --cwd apps/dashboard build` and `bun run --cwd apps/dashboard start`.

The browser calls the same-origin `/api/v1` proxy. Bun forwards the original browser Origin for the server's origin check. Axios sends the browser cookies, and the API sets them HttpOnly. Refreshes are serialized within a tab and across tabs when Web Locks is available. Run the dashboard behind HTTPS when the API issues Secure cookies in production.

## Demonstrate the MVP

1. Register or sign in. Create a family, then add a child in **Children**.
2. Open the child's profile and generate a pairing code. Pair through a compatible child client, or use the backend's documented Requestly pairing request with a clearly labeled test device. Refresh the child’s device list.
3. Open **Policies**. Stage an app rule, a manual website rule, a daily limit, and a bedtime schedule. Click **Publish policy**. Verify the version in the policy history.
4. Inspect **Devices** for the desired version, the device-reported applied version, capabilities, and the compiled policy preview. With a test device, a valid acknowledgement sent through the [device API](../../docs/API.md) demonstrates the synchronization contract. Physical enforcement requires a compatible native child client and the relevant permissions.
5. Open **Activity** to filter real records by child, date and device. Unpaired devices and devices that have uploaded no telemetry produce empty reports.
6. Open **Notifications** to read and mark notices, then **Settings** to change your profile, review sessions, or sign out. Invitations, email verification and password reset depend on configured backend email delivery.

## Checks

Run these from the repository root:

```sh
bun run --cwd apps/dashboard typecheck
bun run --cwd apps/dashboard lint
bun run --cwd apps/dashboard build
```

The API integration matches browser cookie lifetimes to JWT expiry and adds a family-authorized device policy preview and optional device filtering and newest-first ordering for activity feeds. The dashboard uses the existing Prisma schema and migrations.
