import { NextResponse, type NextRequest } from "next/server";
import { verifyOtpLogin } from "@/lib/authService";
import { otpVerifySchema } from "@/lib/validation";
import { clientIp } from "@/lib/visitor";
import {
  SESSION_COOKIE,
  SESSION_TTL_REMEMBER_SECONDS,
  SESSION_TTL_SECONDS,
  sessionCookieOptions,
  signSessionToken,
} from "@/lib/session";
import { checkReadiness } from "@/lib/readiness";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest): Promise<Response> {
  const readiness = await checkReadiness();
  if (readiness.setup !== "ready") {
    return NextResponse.json(
      {
        error: "not_ready",
        setup: readiness.setup,
        missingEnv: readiness.env.missing,
      },
      { status: 503, headers: NO_STORE },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_request" },
      { status: 400, headers: NO_STORE },
    );
  }

  const parsed = otpVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_request" },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const ip = clientIp(request.headers);
    const outcome = await verifyOtpLogin(parsed.data.email, parsed.data.otp, ip);
    if (!outcome.ok) {
      if (outcome.reason === "locked") {
        const retryAfter = outcome.retryAfterSeconds ?? 60;
        return NextResponse.json(
          { error: "too_many_attempts", retryAfterSeconds: retryAfter },
          {
            status: 429,
            headers: {
              ...NO_STORE,
              "Retry-After": String(retryAfter),
            },
          },
        );
      }
      return NextResponse.json(
        { error: "invalid_or_expired_otp" },
        { status: 401, headers: NO_STORE },
      );
    }

    const ttlSeconds =
      parsed.data.remember === true
        ? SESSION_TTL_REMEMBER_SECONDS
        : SESSION_TTL_SECONDS;
    const token = await signSessionToken(
      {
        sub: outcome.principal.id,
        email: outcome.principal.email,
        name: outcome.principal.name,
        role: outcome.principal.role,
        level: outcome.principal.level,
      },
      ttlSeconds,
    );

    const response = NextResponse.json(
      { ok: true, role: outcome.principal.role },
      { headers: NO_STORE },
    );
    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(ttlSeconds));
    return response;
  } catch {
    return NextResponse.json(
      { error: "database_unavailable" },
      { status: 503, headers: NO_STORE },
    );
  }
}
