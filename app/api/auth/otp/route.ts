import { NextResponse, type NextRequest } from "next/server";
import { requestOtpCode } from "@/lib/authService";
import { otpRequestSchema } from "@/lib/validation";
import { clientIp } from "@/lib/visitor";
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

  const parsed = otpRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_email" },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const ip = clientIp(request.headers);
    const outcome = await requestOtpCode({
      email: parsed.data.email,
      ip,
      origin: request.nextUrl.origin,
      purpose: "login",
    });

    if (!outcome.ok) {
      return NextResponse.json(
        {
          error: "cooldown",
          retryAfterSeconds: outcome.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            ...NO_STORE,
            "Retry-After": String(outcome.retryAfterSeconds),
          },
        },
      );
    }

    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send login code";
    console.error("[auth.otp] delivery failed:", message);
    return NextResponse.json(
      { error: "email_delivery_failed" },
      { status: 502, headers: NO_STORE },
    );
  }
}
