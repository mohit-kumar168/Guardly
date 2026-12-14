# Guardly API reference

Paths below are relative to `/api/v1`, except the root health endpoints. Send JSON with `Content-Type: application/json`. Identifiers are UUIDs. Success responses use `{"success":true,"statusCode":200,"message":"Success","data":{}}`. List responses that support cursors return `data.data` and `data.page` containing `nextCursor` and `hasMore`. Reuse cursors with the same filters. Errors contain `success: false`, `statusCode`, `code`, `message`, `errors`, and `requestId`. HTTP 204 and 304 have empty bodies.

- **Parent** uses a parent JWT in `Authorization: Bearer <accessToken>`. Browser clients send `X-Guardly-Client: web` and credentials on sign-in and refresh. The API issues HttpOnly, SameSite=Strict cookies with lifetimes matching their tokens and Secure enabled in production. Credentialed mutations require an exact configured Origin.
- **Device** uses its own Bearer token. A device can only access its own device endpoints. Parent and device refresh tokens must be kept in secure storage. Serialize refresh requests per session. A reused rotated refresh token revokes that session and invalidates its access tokens.
- **Member** includes family viewers. **Writer** is an owner or guardian. **Owner** refers to the family role. Cross-family resource requests receive 404. The default date and clock used for reports are the family's.

## Authentication and accounts

| Method and path | Caller | Input and result |
|---|---|---|
| POST `/auth/register` | Public | `{name,email,password,confirmPassword,familyName?,timezone?}` → 201 user and tokens |
| POST `/auth/login` | Public | `{email,password}` → user and tokens |
| POST `/auth/refresh` | Refresh token | `{refreshToken}` or cookie → user and rotated tokens |
| POST `/auth/logout`, `/auth/logout-all` | Parent | Revoke current or all parent sessions |
| GET `/auth/sessions` | Parent | Active sessions, without token material |
| DELETE `/auth/sessions/:sessionId` | Parent | Revoke an owned session → 204 |
| POST `/auth/change-password` | Parent | `{currentPassword,newPassword}` → revoke sessions |
| POST `/auth/password/forgot` | Public | `{email}` → 202 |
| POST `/auth/password/reset` | Public | `{token,newPassword}` → 204 |
| POST `/auth/email/verify` | Public | `{token}` → 204 |
| POST `/auth/email/resend` | Parent | Send a new email verification token → 204 |
| GET `/me` or `/auth/me` | Parent | Profile and memberships |
| PATCH `/me` | Parent | `{name}` → updated profile |
| DELETE `/me` | Parent | `{password}`; transfer or delete owned families first → 204 |
| PUT `/me/push-token` | Parent | `{token,platform}`, platform Android/iOS/web in uppercase → 204 |

Browser sign-in and refresh return the user with credentials in cookies. Native and other API clients receive credentials under `data.tokens`. New bcrypt passwords have a minimum of 10 characters and a maximum of 72 UTF-8 bytes.

## Families and child profiles

| Method and path | Caller | Input and result |
|---|---|---|
| GET or POST `/families` | Parent | List memberships, or create using `{name,timezone?}` |
| GET `/families/:familyId` | Member | Family, membership roles, and child summaries |
| DELETE `/families/:familyId` | Owner | Delete the family and child data with the family name in `X-Confirm` → 204 |
| GET `/families/:familyId/overview` | Member | Optional `date=YYYY-MM-DD`; usage, default limit, and device status |
| POST `/families/:familyId/members/invitations` | Owner | `{email,role}` where role is `GUARDIAN` or `VIEWER` |
| POST `/families/invitations/accept` | Verified parent | `{token}` issued to the verified email → 204 |
| DELETE `/families/:familyId/members/:userId` | Owner | Remove a guardian or viewer → 204 |
| PUT `/families/:familyId/owner/:userId` | Owner | Transfer ownership to an active guardian → 204 |
| GET or POST `/families/:familyId/children` | Member to read, writer to create | Cursor list, or `{name,birthYear?,avatarColor?}` → 201 with child profile |
| GET, PATCH, or DELETE `/children/:childId` | Member to read, writer to edit, owner to delete | Patch name, birth year or avatar color. Delete with the child name in `X-Confirm` → 204 |
| GET `/families/:familyId/audit-logs` | Owner | Cursor list of family audit records |

Child profiles never authenticate. Child creation automatically creates an empty policy v1.

## Devices

| Method and path | Caller | Input and result |
|---|---|---|
| POST `/children/:childId/pairings` | Writer | `{platformHint?}` → 201 with one-time code, QR payload and expiry |
| POST `/devices/pair` | Public | `{code,device:{platform,name?,appVersion?,osVersion?,enforcementTier?,capabilities?},pushToken?,publicKey?}` → device credentials, signing keys and initial signed policy |
| POST `/devices/auth/refresh` | Device refresh token | `{refreshToken}` → rotated credentials |
| GET `/devices` | Member | Cursor list; `familyId`, `childId`, and `status` are optional filters |
| GET or PATCH `/devices/:deviceId` | Member to read, writer to edit | Details, sync and latest heartbeat; patch `{name?,childId?}` within the family |
| GET `/devices/:deviceId/policy-preview` | Member | Current platform-compiled policy preview, or null when no policy is active |
| POST `/devices/:deviceId/revoke` | Writer | `{reason?}` → revoked status |
| PUT `/devices/:deviceId/capabilities` | Device | `{capabilities:[{key,state,reason?,requiredAction?,since?}]}` |
| PUT `/devices/:deviceId/push-token` | Device | `{token,platform}` |
| POST `/devices/:deviceId/heartbeat` | Device | `{batteryPct?,netType?,permissions?,appVersion?,deviceTime?}` → server time and desired version |
| PUT `/devices/:deviceId/inventory` | Android device with active `APP_INVENTORY` | `{apps:[{pkg,label,versionName?}],full}`, up to 2,000 entries |

## Policies and websites

| Method and path | Caller | Input and result |
|---|---|---|
| GET or PUT `/children/:childId/policy` | Member to read, writer to publish | Current document and version; publish with `{baseVersion,document,changeNote?}` |
| GET `/children/:childId/policy/versions` | Member | Cursor-paged versions |
| GET `/children/:childId/policy/versions/:version` | Member | One historical version |
| POST `/children/:childId/policy/websites` | Writer | `{baseVersion,domain,action?,includeSubdomains?}` |
| PATCH `/children/:childId/policy/websites/:domain` | Writer | Same body; path domain identifies the rule being replaced |
| DELETE `/children/:childId/policy/websites/:domain` | Writer | `{baseVersion}` |
| POST `/children/:childId/exceptions` | Writer | `{kind,validUntil,extraMinutes?,app?,domain?,scheduleId?,longGrant?}` |
| POST `/children/:childId/emergency-lock` | Writer | `{lock,until?,message?}` |
| GET `/devices/:deviceId/policy` | Device | Send the last response's `ETag` in `If-None-Match`; returns compiled document with Ed25519 JWS or 304 |
| POST `/devices/:deviceId/policy/acknowledge` | Device | `{version,status,results?,appliedAt}` |

Start edits from a GET response. The document contains `screenTime`, `apps`, `web`, `schedules`, `exceptions`, and optional `emergency`. Publish with the retrieved `version` as `baseVersion`. A concurrent edit returns 409. The policy, immutable revision, and desired version advance together. Device cache refresh uses the ETag rather than a policy version number so that signing leases can renew without a policy edit.

New website policies start with empty allow and block lists and SafeSearch off. Enter a bare DNS name. The API normalizes case, trailing dots, and internationalized names and rejects duplicate normalized rules. The former adult category is retired. Historical rows are preserved and manual website rules remain available after upgrading. Other supported website categories are explicit opt-ins.

```sh
curl -X POST "http://localhost:8000/api/v1/children/$CHILD_ID/policy/websites" \
  -H "Authorization: Bearer $PARENT_ACCESS_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"baseVersion":1,"domain":"Example.org.","action":"BLOCK","includeSubdomains":true}'
```

## Activity, reports, and notifications

| Method and path | Caller | Input and result |
|---|---|---|
| POST `/devices/:deviceId/activities/batch` | Device | `{batchId,deviceTime?,sessions?,visits?,blockedAttempts?}`; optional matching `Idempotency-Key`; 500 events total |
| GET `/children/:childId/usage` | Member | `from`, `to` (inclusive YYYY-MM-DD), `groupBy=day\|week\|hour\|app\|category\|domain`, optional `deviceId` |
| GET `/children/:childId/activities` | Member | UTC date range, cursor, limit, optional `deviceId`, optional `newest=true`, and `kind=sessions\|visits\|blockedAttempts` |
| GET `/children/:childId/blocked-attempts` | Member | Same dates, device filter, sort, and pagination; blocked attempts only |
| GET `/children/:childId/activity-export` | Owner | Same filters as the activity feed; page each event kind for a JSON export |
| GET `/children/:childId/apps` | Member | Installed app union with catalogue categories |
| GET `/notifications` | Parent | `limit`, `cursor`, `unreadOnly=true` |
| POST `/notifications/:id/read` | Parent | Mark an owned notification read |
| GET `/catalog/apps` | Parent | Optional `category` filter |
| GET `/catalog/domain-lists/:categoryId` | Device | Existing opted-in category data |
| GET `/health`, `/ready` | Public | Root liveness and database readiness |

A session includes `clientSessionId`, `appKey`, `startedAt`, `endedAt`, and `durationSec`. A visit includes `clientEventId`, `domain`, `visitedAt`, `source` (`DNS` or `BROWSER_EXTENSION`), and optional `blocked` or browser `activeSec`. A blocked attempt includes `clientEventId`, `kind`, `subject`, `reason`, and `occurredAt`. Timestamps use ISO 8601. Server capability checks require reported active app usage or website history permission for corresponding telemetry. The on-device client must explain the collection and obtain permission. Activity accepts domain names and supported identifiers. It does not accept full URLs, messages, screenshots, or location.

The response returns accepted counts, duplicate count, rejected event indices, server time, and desired policy version. Replaying a batch ID returns its original response. Weekly buckets start on Monday. Website durations are separate from app screen time. Aggregates use the family time zone and group repeated local hours together.
