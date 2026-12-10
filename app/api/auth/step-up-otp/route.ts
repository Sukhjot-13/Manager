import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requirePrincipal } from "@/lib/auth";
import { requestOtpCode } from "@/lib/authService";
import { clientIp } from "@/lib/visitor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Authenticated step-up OTP endpoint used before high-risk actions (such as
 * exporting decrypted .env secrets). Sends a 6-digit code via Brevo to the
 * currently signed-in user's verified email address.
 */
export async function POST(request: NextRequest): Promise<Response> {
  try {
    const principal = await requirePrincipal(request);
    const outcome = await requestOtpCode({
      email: principal.email,
      ip: clientIp(request.headers),
      origin: request.nextUrl.origin,
      purpose: "export",
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: "cooldown", retryAfterSeconds: outcome.retryAfterSeconds },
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
    if (error instanceof Error && error.message.includes("Brevo")) {
      return NextResponse.json(
        { error: "email_delivery_failed" },
        { status: 502, headers: NO_STORE },
      );
    }
    return errorResponse(error);
  }
}
