/**
 * OTP box-input helpers (aligned with ResumeBuilder & Finance App).
 * Zero server imports so client components can safely import this module.
 */

export const OTP_LENGTH = 6;

const BLANK = " ";

export function otpDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

export function isOtpComplete(value: unknown, length: number = OTP_LENGTH): boolean {
  return otpDigits(value).length === length;
}

export function sanitizeBoxInput(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(-1);
}

export function setOtpBox(
  value: unknown,
  index: number,
  digit: string,
  length: number = OTP_LENGTH,
): string {
  const next = String(value ?? "").padEnd(length, BLANK).split("").slice(0, length);
  next[index] = digit || BLANK;
  return next.join("");
}

export function clearOtpBoxBefore(
  value: unknown,
  index: number,
  length: number = OTP_LENGTH,
): string {
  const next = String(value ?? "").padEnd(length, BLANK).split("").slice(0, length);
  next[index - 1] = BLANK;
  return next.join("");
}
