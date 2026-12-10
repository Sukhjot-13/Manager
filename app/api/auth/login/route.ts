import { NextResponse } from "next/server";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Password-based login has been replaced by passwordless Brevo email OTP
 * (/api/auth/otp + /api/auth/verify-otp).
 */
export async function POST(): Promise<Response> {
  return NextResponse.json(
    {
      error: "password_login_disabled",
      message: "Use email OTP login via /api/auth/otp and /api/auth/verify-otp.",
    },
    { status: 410, headers: NO_STORE },
  );
}
