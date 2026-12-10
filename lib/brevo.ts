import { brevoConfig } from "@/lib/env";

const DEFAULT_BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

function resolveBrevoApiUrl(): string {
  const override = process.env.BREVO_API_URL?.trim();
  if (!override) {
    return DEFAULT_BREVO_API_URL;
  }
  try {
    const parsed = new URL(override);
    // Only permit overriding the Brevo endpoint to local loopback for E2E tests.
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "::1")
    ) {
      return parsed.toString();
    }
  } catch {
    // Fall back to default Brevo endpoint on invalid URL.
  }
  return DEFAULT_BREVO_API_URL;
}

export type OtpEmailPurpose = "login" | "export";

export type SendOtpEmailInput = {
  to: string;
  otp: string;
  expiryMinutes: number;
  magicLink?: string;
  purpose?: OtpEmailPurpose;
};

type BrevoSenderFn = (input: SendOtpEmailInput) => Promise<void>;

let testOverrideSender: BrevoSenderFn | null = null;

/** Test hook to intercept Brevo email delivery without real HTTP calls. */
export function setBrevoTestSender(sender: BrevoSenderFn | null): void {
  testOverrideSender = sender;
}

export function buildOtpEmailPayload(input: SendOtpEmailInput): {
  subject: string;
  htmlContent: string;
  textContent: string;
} {
  const isExport = input.purpose === "export";
  const subject = isExport
    ? "Your verification code to export .env secrets in Manager"
    : "Your login code for Manager";
  const intro = isExport
    ? `Use the verification code below to confirm your .env export. It expires in ${input.expiryMinutes} minutes.`
    : `Use the code below to sign in to Manager. It expires in ${input.expiryMinutes} minutes.`;
  const linkBlock =
    !isExport && input.magicLink
      ? `<p style="margin:24px 0 0;"><a href="${input.magicLink}" style="display:inline-block;background-color:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;border-radius:8px;padding:12px 28px;">Sign in instantly</a></p>`
      : "";

  const htmlContent = `
<html>
  <body style="margin:0;padding:0;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:520px;margin:0 auto;padding:32px 24px;">
      <div style="background-color:#ffffff;border-radius:12px;padding:32px;text-align:center;">
        <h1 style="font-size:20px;color:#111827;margin:0 0 8px;">Manager</h1>
        <p style="font-size:14px;color:#6b7280;margin:0 0 24px;">${intro}</p>
        <div style="display:inline-block;background-color:#f3f4f6;border-radius:8px;padding:16px 32px;font-size:32px;font-weight:bold;letter-spacing:8px;color:#111827;">${input.otp}</div>
        ${linkBlock}
        <p style="font-size:12px;color:#9ca3af;margin:24px 0 0;">If you didn't request this code, you can safely ignore this email.</p>
      </div>
    </div>
  </body>
</html>`;

  const textContent = isExport
    ? `Your Manager .env export verification code is ${input.otp}. It expires in ${input.expiryMinutes} minutes.`
    : input.magicLink
      ? `Your Manager login code is ${input.otp}. It expires in ${input.expiryMinutes} minutes.\n\nOr sign in instantly: ${input.magicLink}`
      : `Your Manager login code is ${input.otp}. It expires in ${input.expiryMinutes} minutes.`;

  return { subject, htmlContent, textContent };
}

export async function sendOtpEmail(input: SendOtpEmailInput): Promise<void> {
  if (testOverrideSender !== null) {
    await testOverrideSender(input);
    return;
  }

  const { apiKey, senderEmail } = brevoConfig();
  const { subject, htmlContent, textContent } = buildOtpEmailPayload(input);

  const response = await fetch(resolveBrevoApiUrl(), {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: "Manager", email: senderEmail },
      to: [{ email: input.to }],
      subject,
      htmlContent,
      textContent,
    }),
  });

  if (!response.ok) {
    // Never log or include the request payload (contains live OTP).
    throw new Error(`Brevo email delivery failed with status ${response.status}`);
  }
}
