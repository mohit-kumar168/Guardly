import { expect, test } from "bun:test";
import request from "supertest";
import { randomUUID } from "node:crypto";

const testUrl = process.env.GUARDLY_TEST_DATABASE_URL;
if (testUrl) {
  const parsed = new URL(testUrl);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) ||
    parsed.pathname !== "/guardly_test" ||
    testUrl !== process.env.DATABASE_URL
  ) {
    throw new Error(
      "Integration tests require DATABASE_URL and GUARDLY_TEST_DATABASE_URL set to the same local guardly_test database",
    );
  }
}

test.skipIf(!testUrl)(
  "parent and device API lifecycle against dedicated PostgreSQL",
  async () => {
    const { app } = await import("../src/app");
    const { prisma } = await import("../src/db/prisma");
    const { hashToken } = await import("../src/utils/crypto");
    const api = request(app);
    const password = "Integration!746";
    const first = await api
      .post("/api/v1/auth/register")
      .send({
        email: `parent-${randomUUID()}@example.com`,
        name: "Parent",
        password,
        confirmPassword: password,
        familyName: "Test family",
        timezone: "UTC",
      })
      .expect(201);
    const { accessToken, refreshToken } = first.body.data.tokens;
    const familyId: string = first.body.data.user.familyId;
    const parent = `Bearer ${accessToken}`;

    const second = await api
      .post("/api/v1/auth/register")
      .send({
        email: `other-${randomUUID()}@example.com`,
        name: "Other",
        password,
        confirmPassword: password,
      })
      .expect(201);
    const other = `Bearer ${second.body.data.tokens.accessToken}`;
    await api
      .get(`/api/v1/families/${familyId}`)
      .set("Authorization", other)
      .expect(404);
    await api
      .post(`/api/v1/families/${familyId}/children`)
      .set("Authorization", other)
      .send({ name: "Child" })
      .expect(404);
    const child = await api
      .post(`/api/v1/families/${familyId}/children`)
      .set("Authorization", parent)
      .send({ name: "Child" })
      .expect(201);
    const childId: string = child.body.data.id;
    const childPath = `/api/v1/children/${childId}`;

    const otherId: string = second.body.data.user.id;
    const inviteToken = randomUUID();
    await prisma.user.update({
      where: { id: otherId },
      data: { emailVerifiedAt: new Date() },
    });
    await prisma.invitation.create({
      data: {
        familyId,
        email: second.body.data.user.email,
        role: "VIEWER",
        tokenHash: hashToken(inviteToken),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await api
      .post("/api/v1/families/invitations/accept")
      .set("Authorization", other)
      .send({ token: inviteToken })
      .expect(204);
    await api
      .get(`${childPath}/policy`)
      .set("Authorization", other)
      .expect(200);
    await api
      .post(`${childPath}/policy/websites`)
      .set("Authorization", other)
      .send({ baseVersion: 1, domain: "viewer.example" })
      .expect(403);
    await api
      .delete(`/api/v1/families/${familyId}/members/${otherId}`)
      .set("Authorization", parent)
      .expect(204);

    const initial = await api
      .get(`${childPath}/policy`)
      .set("Authorization", parent)
      .expect(200);
    expect(initial.body.data.document.web).toEqual({
      mode: "DENYLIST",
      allowedDomains: [],
      blockedDomains: [],
      blockedCategories: [],
      safeSearch: false,
    });
    await api
      .get(`${childPath}/policy`)
      .set("Authorization", other)
      .expect(404);
    await api
      .post(`${childPath}/policy/websites`)
      .set("Authorization", parent)
      .send({ baseVersion: 1, domain: "https://example.com/path" })
      .expect(400);

    const added = await api
      .post(`${childPath}/policy/websites`)
      .set("Authorization", parent)
      .send({
        baseVersion: 1,
        domain: "EXAMPLE.COM.",
        includeSubdomains: false,
      })
      .expect(200);
    expect(added.body.data.document.web.blockedDomains).toEqual([
      { domain: "example.com", includeSubdomains: false },
    ]);
    await api
      .post(`${childPath}/policy/websites`)
      .set("Authorization", parent)
      .send({ baseVersion: 2, domain: "Example.com" })
      .expect(400);

    const pairing = await api
      .post(`${childPath}/pairings`)
      .set("Authorization", parent)
      .send({ platformHint: "ANDROID" })
      .expect(201);
    const pairBody = {
      code: pairing.body.data.code,
      device: {
        platform: "ANDROID",
        appVersion: "1.0.0",
        capabilities: [{ key: "APP_USAGE_READ", state: "ACTIVE" }],
      },
    };
    const paired = await api
      .post("/api/v1/devices/pair")
      .send(pairBody)
      .expect(201);
    await api.post("/api/v1/devices/pair").send(pairBody).expect(400);
    const device = `Bearer ${paired.body.data.accessToken}`;
    const devicePath = `/api/v1/devices/${paired.body.data.deviceId}`;
    const synced = await api
      .get(`${devicePath}/policy`)
      .set("Authorization", device)
      .expect(200);
    expect(synced.body.data.compiled.payload.dns.blocked).toEqual([
      { domain: "example.com", includeSubdomains: false },
    ]);
    expect(synced.body.data.compiled.payload.dns.categoryLists).toEqual([]);
    const preview = await api
      .get(`${devicePath}/policy-preview`)
      .set("Authorization", parent)
      .expect(200);
    expect(preview.body.data).toEqual(synced.body.data.compiled);
    await api
      .get(`${devicePath}/policy-preview`)
      .set("Authorization", other)
      .expect(404);
    await api
      .get(`${devicePath}/policy-preview`)
      .set("Authorization", device)
      .expect(401);

    const etag = synced.headers.etag;
    if (!etag) throw new Error("Policy response is missing an ETag");
    await api
      .get(`${devicePath}/policy`)
      .set("Authorization", device)
      .set("If-None-Match", etag)
      .expect(304);
    const ack = {
      version: 2,
      status: "APPLIED",
      appliedAt: new Date().toISOString(),
    };
    const firstAck = await api
      .post(`${devicePath}/policy/acknowledge`)
      .set("Authorization", device)
      .send(ack)
      .expect(200);
    const replayAck = await api
      .post(`${devicePath}/policy/acknowledge`)
      .set("Authorization", device)
      .send(ack)
      .expect(200);
    expect(replayAck.body.data.id).toBe(firstAck.body.data.id);

    await api
      .patch(`${childPath}/policy/websites/example.com`)
      .set("Authorization", parent)
      .send({ baseVersion: 2, domain: "example.org" })
      .expect(200);
    await api
      .delete(`${childPath}/policy/websites/example.org`)
      .set("Authorization", parent)
      .send({ baseVersion: 3 })
      .expect(200);
    const latest = await api
      .get(`${devicePath}/policy`)
      .set("Authorization", device)
      .expect(200);
    expect(latest.body.data.compiled.payload.dns.blocked).toEqual([]);

    const start = new Date(Date.now() - 1000);
    const end = new Date(start.getTime() + 1000);
    const batch = {
      batchId: randomUUID(),
      sessions: [
        {
          clientSessionId: "elapsed-1",
          appKey: "com.example.app",
          startedAt: start.toISOString(),
          endedAt: end.toISOString(),
          durationSec: 1,
        },
      ],
    };
    const sent = await api
      .post(`${devicePath}/activities/batch`)
      .set("Authorization", device)
      .send(batch)
      .expect(200);
    expect(sent.body.data.accepted.sessions).toBe(1);
    const replay = await api
      .post(`${devicePath}/activities/batch`)
      .set("Authorization", device)
      .send(batch)
      .expect(200);
    expect(replay.body.data).toEqual(sent.body.data);
    const duplicate = await api
      .post(`${devicePath}/activities/batch`)
      .set("Authorization", device)
      .send({ ...batch, batchId: randomUUID() })
      .expect(200);
    expect(duplicate.body.data.duplicates).toBe(1);
    const day = start.toISOString().slice(0, 10);
    const usage = await api
      .get(
        `${childPath}/usage?from=${day}&to=${end.toISOString().slice(0, 10)}`,
      )
      .set("Authorization", parent)
      .expect(200);
    expect(
      usage.body.data.series.reduce(
        (total: number, row: { seconds: number }) => total + row.seconds,
        0,
      ),
    ).toBe(1);
    const activitiesUrl = `${childPath}/activities?kind=sessions&from=${day}&to=${end.toISOString().slice(0, 10)}&newest=true`;
    const filtered = await api
      .get(`${activitiesUrl}&deviceId=${paired.body.data.deviceId}`)
      .set("Authorization", parent)
      .expect(200);
    expect(filtered.body.data.data).toHaveLength(1);
    await api
      .get(`${activitiesUrl}&deviceId=${randomUUID()}`)
      .set("Authorization", parent)
      .expect(200)
      .expect((response) => expect(response.body.data.data).toEqual([]));

    const hourly = await api
      .get(
        `${childPath}/usage?groupBy=hour&from=${day}&to=${end.toISOString().slice(0, 10)}`,
      )
      .set("Authorization", parent)
      .expect(200);
    expect(hourly.body.data.series[0].key).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:00$/,
    );

    const { runStaleDevicesJob, runRetentionJob } = await import("../src/jobs");
    const deviceId: string = paired.body.data.deviceId;
    const expired = await prisma.deviceHeartbeat.create({
      data: { deviceId, at: new Date(Date.now() - 8 * 86400_000) },
    });
    await prisma.device.update({
      where: { id: deviceId },
      data: { lastSeenAt: new Date(Date.now() - 31 * 60_000) },
    });
    await runStaleDevicesJob();
    await api
      .post(`${devicePath}/heartbeat`)
      .set("Authorization", device)
      .send({})
      .expect(200);
    await api
      .put(`${devicePath}/capabilities`)
      .set("Authorization", device)
      .send({
        capabilities: [{ key: "APP_USAGE_READ", state: "PERMISSION_REQUIRED" }],
      })
      .expect(204);
    await runRetentionJob();
    expect(
      await prisma.deviceHeartbeat.findUnique({ where: { id: expired.id } }),
    ).toBeNull();
    const notices = await api
      .get("/api/v1/notifications")
      .set("Authorization", parent)
      .expect(200);
    expect(
      notices.body.data.data.map((row: { type: string }) => row.type),
    ).toEqual(
      expect.arrayContaining([
        "DEVICE_OFFLINE",
        "DEVICE_ONLINE",
        "TAMPER_DETECTED",
        "POLICY_UPDATED",
      ]),
    );

    const rotatedDevice = await api
      .post("/api/v1/devices/auth/refresh")
      .send({
        refreshToken: paired.body.data.refreshToken,
      })
      .expect(200);
    expect(rotatedDevice.body.data.refreshToken).not.toBe(
      paired.body.data.refreshToken,
    );

    await api
      .post(`${devicePath}/revoke`)
      .set("Authorization", parent)
      .send({})
      .expect(200);
    await api
      .get(`${devicePath}/policy`)
      .set("Authorization", device)
      .expect(401);

    for (const [platform, kind] of [["IOS", "ios"], ["BROWSER", "browser"]] as const) {
      const code = await api.post(`${childPath}/pairings`)
        .set("Authorization", parent).send({ platformHint: platform }).expect(201);
      const client = await api.post("/api/v1/devices/pair")
        .send({ code: code.body.data.code, device: { platform, appVersion: "1.0.0" } }).expect(201);
      const clientPath = `/api/v1/devices/${client.body.data.deviceId}`;
      const authorization = `Bearer ${client.body.data.accessToken}`;
      const compiled = await api.get(`${clientPath}/policy`).set("Authorization", authorization).expect(200);
      expect(compiled.body.data.compiled.kind).toBe(kind);
      await api.put(`${clientPath}/capabilities`).set("Authorization", authorization).send({
        capabilities: [{ key: "SCREEN_TIME_LIMIT", state: "PERMISSION_REQUIRED" }],
      }).expect(204);
      const version = compiled.body.data.compiled.policyVersion;
      await api.post(`${clientPath}/policy/acknowledge`).set("Authorization", authorization)
        .send({ version, status: "PARTIAL", appliedAt: new Date().toISOString() }).expect(200);
      const detail = await api.get(clientPath).set("Authorization", parent).expect(200);
      expect(detail.body.data.latestDelivery).toMatchObject({ version, status: "PARTIAL" });
    }

    const rotation = await api
      .post("/api/v1/auth/refresh")
      .send({ refreshToken })
      .expect(200);
    expect(rotation.body.data.tokens.refreshToken).not.toBe(refreshToken);
    const reuse = await api
      .post("/api/v1/auth/refresh")
      .send({ refreshToken })
      .expect(401);
    expect(reuse.body.code).toBe("TOKEN_REUSED");
    await api
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${rotation.body.data.tokens.accessToken}`)
      .expect(401);
    const resetToken = randomUUID();
    await prisma.verificationToken.create({
      data: {
        userId: otherId,
        type: "PASSWORD_RESET",
        tokenHash: hashToken(resetToken),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const reset = { token: resetToken, newPassword: "New-Integration!849" };
    await api.post("/api/v1/auth/password/reset").send(reset).expect(204);
    await api.post("/api/v1/auth/password/reset").send(reset).expect(410);
    await api.get("/api/v1/me").set("Authorization", other).expect(401);
  },
  30000,
);
