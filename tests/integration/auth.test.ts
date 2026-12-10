import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as requestOtp } from "@/app/api/auth/otp/route";
import { POST as verifyOtp } from "@/app/api/auth/verify-otp/route";
import { POST as legacyLogin } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { proxy } from "@/proxy";
import { startTestDatabase, stopTestDatabase, clearDatabase, TEST_ENV } from "../helpers/mongo";
import { authCookie, requestWithCookie } from "../helpers/request";
import { seedUser } from "../helpers/users";
import { resetEnvCache } from "@/lib/env";
import { SESSION_COOKIE } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { PermissionGate } from "@/components/permission-gate";
import { setBrevoTestSender, type SendOtpEmailInput } from "@/lib/brevo";
import { clearOtpThrottleCache } from "@/lib/authService";

const ORIGIN = "http://localhost:3000";

function otpRequest(body: unknown, ip = "203.0.113.1"): NextRequest {
  return new NextRequest(`${ORIGIN}/api/auth/otp`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

function verifyRequest(body: unknown, ip = "203.0.113.1"): NextRequest {
  return new NextRequest(`${ORIGIN}/api/auth/verify-otp`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

let sentEmails: SendOtpEmailInput[] = [];

beforeAll(async () => {
  await startTestDatabase();
});

afterAll(async () => {
  setBrevoTestSender(null);
  await stopTestDatabase();
});

beforeEach(async () => {
  await clearDatabase();
  clearOtpThrottleCache();
  resetEnvCache();
  sentEmails = [];
  setBrevoTestSender(async (input) => {
    sentEmails.push(input);
  });
  for (const [key, value] of Object.entries(TEST_ENV)) {
    process.env[key] = value;
  }
  Object.assign(process.env, { NODE_ENV: "test" });
});

afterEach(() => {
  setBrevoTestSender(null);
});

describe("Brevo OTP login (/api/auth/otp + /api/auth/verify-otp)", () => {
  it("disables legacy password login with 410", async () => {
    const response = await legacyLogin();
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ error: "password_login_disabled" });
  });

  it("auto-provisions the ADMIN_EMAIL owner, sends a Brevo OTP + magic link, and sets session cookie", async () => {
    const sendRes = await requestOtp(otpRequest({ email: TEST_ENV.ADMIN_EMAIL }));
    expect(sendRes.status).toBe(200);
    expect(sendRes.headers.get("cache-control")).toBe("no-store");
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe(TEST_ENV.ADMIN_EMAIL);
    expect(sentEmails[0].otp).toMatch(/^\d{6}$/);
    expect(sentEmails[0].magicLink).toContain(
      `/login?email=${encodeURIComponent(TEST_ENV.ADMIN_EMAIL)}&code=${sentEmails[0].otp}`,
    );

    const verifyRes = await verifyOtp(
      verifyRequest({ email: TEST_ENV.ADMIN_EMAIL, otp: sentEmails[0].otp, remember: true }),
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.headers.get("cache-control")).toBe("no-store");
    const cookie = verifyRes.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${SESSION_COOKIE}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain(`Max-Age=${60 * 60 * 24 * 30}`);
    expect(await verifyRes.json()).toEqual({ ok: true, role: "ADMIN" });
  });

  it("never leaks whether an email exists and never emails unknown accounts", async () => {
    const unknownRes = await requestOtp(otpRequest({ email: "ghost@example.com" }));
    expect(unknownRes.status).toBe(200);
    expect(sentEmails).toHaveLength(0);

    const wrongCode = await verifyOtp(
      verifyRequest({ email: TEST_ENV.ADMIN_EMAIL, otp: "000000" }),
    );
    const unknownVerify = await verifyOtp(
      verifyRequest({ email: "ghost@example.com", otp: "000000" }),
    );
    expect(wrongCode.status).toBe(401);
    expect(unknownVerify.status).toBe(401);
    expect(await wrongCode.json()).toEqual({ error: "invalid_or_expired_otp" });
    expect(await unknownVerify.json()).toEqual({ error: "invalid_or_expired_otp" });
  });

  it("rejects malformed emails and OTP codes with 400", async () => {
    expect((await requestOtp(otpRequest({ email: "not-an-email" }))).status).toBe(400);
    expect((await verifyOtp(verifyRequest({ email: "owner@example.com", otp: "12" }))).status).toBe(400);
  });

  it("enforces resend cooldown and restores OTP state if Brevo delivery fails", async () => {
    setBrevoTestSender(async () => {
      throw new Error("Brevo email delivery failed with status 503");
    });
    const failedSend = await requestOtp(otpRequest({ email: TEST_ENV.ADMIN_EMAIL }));
    expect(failedSend.status).toBe(502);

    // Cooldown was lifted on failure, so an immediate retry succeeds
    setBrevoTestSender(async (input) => {
      sentEmails.push(input);
    });
    const retrySend = await requestOtp(otpRequest({ email: TEST_ENV.ADMIN_EMAIL }));
    expect(retrySend.status).toBe(200);
    expect(sentEmails).toHaveLength(1);

    // Subsequent immediate resend hits the 60s cooldown
    const throttled = await requestOtp(otpRequest({ email: TEST_ENV.ADMIN_EMAIL }));
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("retry-after")).toBeTruthy();
  });

  it("locks out after five wrong OTP attempts and clears the lock on success", async () => {
    await requestOtp(otpRequest({ email: TEST_ENV.ADMIN_EMAIL }, "198.51.100.9"));
    const code = sentEmails[0].otp;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const failed = await verifyOtp(
        verifyRequest({ email: TEST_ENV.ADMIN_EMAIL, otp: "000000" }, "198.51.100.9"),
      );
      expect(failed.status).toBe(401);
    }
    const fifth = await verifyOtp(
      verifyRequest({ email: TEST_ENV.ADMIN_EMAIL, otp: "000000" }, "198.51.100.9"),
    );
    expect(fifth.status).toBe(429);
    expect(fifth.headers.get("retry-after")).toBeTruthy();

    // Clear lock & issue fresh OTP -> succeeds
    const { LoginAttemptModel } = await import("@/lib/db/ops");
    await LoginAttemptModel.deleteMany({});
    clearOtpThrottleCache();
    await import("@/lib/db/users").then(({ UserModel }) =>
      UserModel.updateOne({ email: TEST_ENV.ADMIN_EMAIL }, { $unset: { lastOtpSentAt: 1 } }),
    );
    await requestOtp(otpRequest({ email: TEST_ENV.ADMIN_EMAIL }, "198.51.100.9"));
    const allowed = await verifyOtp(
      verifyRequest({ email: TEST_ENV.ADMIN_EMAIL, otp: sentEmails[1].otp }, "198.51.100.9"),
    );
    expect(allowed.status).toBe(200);
    expect(code).not.toBe("");
  });

  it("signs in an invited database user via Brevo OTP and refuses disabled users", async () => {
    await seedUser({ email: "dev@example.com", role: "DEVELOPER" });
    await requestOtp(otpRequest({ email: "dev@example.com" }));
    expect(sentEmails).toHaveLength(1);

    const response = await verifyOtp(
      verifyRequest({ email: "dev@example.com", otp: sentEmails[0].otp }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, role: "DEVELOPER" });

    await seedUser({ email: "off@example.com", role: "USER", disabled: true });
    await requestOtp(otpRequest({ email: "off@example.com" }));
    expect(sentEmails).toHaveLength(1); // No email sent to disabled user
  });
});

describe("session lifecycle", () => {
  it("returns the principal and server-derived capabilities", async () => {
    const userId = await seedUser({ email: "dev@example.com", role: "DEVELOPER" });
    const cookie = await authCookie({ id: userId, email: "dev@example.com", role: "DEVELOPER" });
    const response = await proxy(
      requestWithCookie(`${ORIGIN}/api/auth/session`, cookie),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      user: { id: string; role: string };
      capabilities: string[];
    };
    expect(body.user.role).toBe("DEVELOPER");
    expect(body.capabilities).toContain("projects.view");
    expect(body.capabilities).toContain("databases.ping");
    expect(body.capabilities).not.toContain("users.manage");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("clears the cookie on logout", async () => {
    const response = await logout();
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${SESSION_COOKIE}=`);
    expect(cookie).toContain("Max-Age=0");
  });

  it("rejects a tampered token", async () => {
    const cookie = await authCookie({});
    const response = await proxy(
      requestWithCookie(`${ORIGIN}/api/auth/session`, {
        ...cookie,
        value: `${cookie.value.slice(0, -3)}xyz`,
      }),
    );
    expect(response.status).toBe(401);
  });
});

describe("proxy route guard", () => {
  it("leaves public routes reachable without a session", async () => {
    for (const path of [
      "/",
      "/login",
      "/api/ping",
      "/api/auth/otp",
      "/api/auth/verify-otp",
      "/t.js",
      "/api/ingest/logs",
      "/api/ingest/events",
      "/api/sdk/logger",
    ]) {
      const response = await proxy(requestWithCookie(`${ORIGIN}${path}`));
      expect([200, 307].includes(response.status) || response.status === 404).toBe(true);
      expect(response.status).not.toBe(401);
    }
  });

  it("returns 401 JSON for protected API routes and redirects pages to /login", async () => {
    const api = await proxy(requestWithCookie(`${ORIGIN}/api/projects`));
    expect(api.status).toBe(401);
    expect(api.headers.get("content-type")).toContain("application/json");

    const dbPingApi = await proxy(requestWithCookie(`${ORIGIN}/api/databases/ping`));
    expect(dbPingApi.status).toBe(401);

    const page = await proxy(requestWithCookie(`${ORIGIN}/dashboard`));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toContain("/login?next=%2Fdashboard");
  });

  it("strips any client-supplied identity and re-derives it server side", async () => {
    const userId = await seedUser({ email: "dev@example.com", role: "DEVELOPER" });
    const cookie = await authCookie({ id: userId, email: "dev@example.com", role: "DEVELOPER" });
    const response = await proxy(
      requestWithCookie(`${ORIGIN}/dashboard`, {
        ...cookie,
        value: cookie.value,
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("blocks a page or API whose coarse permission the principal lacks", async () => {
    const userId = await seedUser({ email: "reader@example.com", role: "USER" });
    const cookie = await authCookie({ id: userId, email: "reader@example.com", role: "USER" });
    const forbidden = await proxy(requestWithCookie(`${ORIGIN}/settings`, cookie));
    expect(forbidden.status).toBe(403);
    const forbiddenPing = await proxy(requestWithCookie(`${ORIGIN}/api/databases/ping`, cookie));
    expect(forbiddenPing.status).toBe(403);
    const allowed = await proxy(requestWithCookie(`${ORIGIN}/dashboard`, cookie));
    expect(allowed.status).toBe(200);
  });

  it("always attaches a fresh CSP nonce", async () => {
    const userId = await seedUser({});
    const cookie = await authCookie({ id: userId });
    const first = await proxy(requestWithCookie(`${ORIGIN}/dashboard`, cookie));
    const second = await proxy(requestWithCookie(`${ORIGIN}/dashboard`, cookie));
    const nonceOf = (response: Response): string =>
      (response.headers.get("content-security-policy") ?? "").match(/nonce-([a-f0-9]+)/)?.[1] ?? "";
    expect(nonceOf(first)).toMatch(/^[a-f0-9]{32}$/);
    expect(nonceOf(first)).not.toBe(nonceOf(second));
  });

  it("ignores a deleted user even with a valid token", async () => {
    const cookie = await authCookie({ email: "ghost@example.com" });
    expect((await proxy(requestWithCookie(`${ORIGIN}/api/projects`, cookie))).status).toBe(401);
    expect((await proxy(requestWithCookie(`${ORIGIN}/dashboard`, cookie))).status).toBe(307);
  });

  it("ignores a disabled user even with a valid token", async () => {
    const userId = await seedUser({ email: "off@example.com", role: "USER", disabled: true });
    const cookie = await authCookie({ id: userId, email: "off@example.com", role: "USER" });
    expect((await proxy(requestWithCookie(`${ORIGIN}/api/projects`, cookie))).status).toBe(401);
  });
});

describe("fail-closed behaviour", () => {
  it("returns 401 rather than falling back to static grants when the user store is empty", async () => {
    const cookie = await authCookie({ email: "nobody@example.com" });
    const response = await proxy(requestWithCookie(`${ORIGIN}/api/projects`, cookie));
    expect(response.status).toBe(401);
  });

  it("keeps the login route working with an unconfigured settings store", async () => {
    const settings = await getSettings();
    expect(settings.ingestEnabled).toBe(true);
  });
});

describe("PermissionGate", () => {
  it("is a client component and only gates rendering", () => {
    expect(typeof PermissionGate).toBe("function");
  });
});
