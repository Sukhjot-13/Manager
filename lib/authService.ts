import { createHash, randomInt } from "node:crypto";
import { connectToDatabase } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/users";
import { LoginAttemptModel } from "@/lib/db/ops";
import { adminEmail, appUrl } from "@/lib/env";
import { sendOtpEmail, type OtpEmailPurpose } from "@/lib/brevo";
import { timingSafeEqualString } from "@/lib/crypto";
import { ROLES, type RoleKey } from "@/lib/permissions";

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const OTP_EXPIRY_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

export type OtpRequestOutcome =
  | { ok: true; delivered: boolean }
  | { ok: false; reason: "cooldown"; retryAfterSeconds: number };

export type OtpVerifyOutcome =
  | {
      ok: true;
      principal: {
        id: string;
        email: string;
        name: string;
        role: RoleKey;
        level: number;
      };
    }
  | { ok: false; reason: "invalid" | "locked" | "disabled"; retryAfterSeconds?: number };

// Uniform in-memory resend throttle keyed on hashed IP + email so responses
// never reveal whether an account exists.
const recentOtpRequests = new Map<string, number>();

export function clearOtpThrottleCache(): void {
  recentOtpRequests.clear();
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function throttleKey(ip: string, email: string): string {
  return sha256(`${ip}:${email}`);
}

function pruneThrottle(now: number): void {
  if (recentOtpRequests.size < 1000) return;
  for (const [key, ts] of recentOtpRequests) {
    if (now - ts > OTP_RESEND_COOLDOWN_MS) {
      recentOtpRequests.delete(key);
    }
  }
}

function identifiersFor(email: string, ip: string): string[] {
  return [`email:${email.toLowerCase()}`, `ip:${ip}`];
}

export async function lockoutRemainingMs(identifiers: string[]): Promise<number> {
  await connectToDatabase();
  const rows = await LoginAttemptModel.find({
    identifier: { $in: identifiers },
    lockedUntil: { $gt: new Date() },
  }).lean();
  if (rows.length === 0) {
    return 0;
  }
  return Math.max(
    ...rows.map((row) => (row.lockedUntil?.getTime() ?? 0) - Date.now()),
  );
}

async function registerFailure(identifiers: string[]): Promise<void> {
  const now = new Date();
  for (const identifier of identifiers) {
    const existing = await LoginAttemptModel.findOne({ identifier }).lean();
    if (existing === null || existing === undefined) {
      await LoginAttemptModel.create({ identifier, count: 1, firstAt: now });
      continue;
    }
    const windowExpired = now.getTime() - existing.firstAt.getTime() > LOCKOUT_MS;
    const count = windowExpired ? 1 : existing.count + 1;
    await LoginAttemptModel.updateOne(
      { identifier },
      {
        $set: {
          count,
          firstAt: windowExpired ? now : existing.firstAt,
          lockedUntil:
            count >= MAX_LOGIN_ATTEMPTS ? new Date(now.getTime() + LOCKOUT_MS) : null,
        },
      },
    ).exec();
  }
}

export async function clearFailures(identifiers: string[]): Promise<void> {
  await LoginAttemptModel.deleteMany({ identifier: { $in: identifiers } }).exec();
}

async function ensureOwnerUser(normalizedEmail: string) {
  let user = await UserModel.findOne({ email: normalizedEmail });
  if (user !== null) {
    return user;
  }
  if (!timingSafeEqualString(normalizedEmail, adminEmail())) {
    return null;
  }
  try {
    user = await UserModel.create({
      email: normalizedEmail,
      name: "Owner",
      passwordHash: "",
      role: "ADMIN",
      accessLevel: ROLES.ADMIN,
    });
    return user;
  } catch (error) {
    const code = (error as { code?: number })?.code;
    if (code === 11000) {
      return UserModel.findOne({ email: normalizedEmail });
    }
    throw error;
  }
}

/**
 * Generates a 6-digit CSPRNG OTP, stores its SHA-256 hash on the user record,
 * and emails it via Brevo (with an instant sign-in magic link for login).
 *
 * For unknown or disabled addresses, returns `{ ok: true, delivered: false }`
 * without emailing so callers cannot enumerate valid Manager accounts.
 */
export async function requestOtpCode(input: {
  email: string;
  ip: string;
  origin?: string;
  purpose?: OtpEmailPurpose;
  bypassCooldown?: boolean;
}): Promise<OtpRequestOutcome> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const now = Date.now();
  const key = throttleKey(input.ip, normalizedEmail);
  pruneThrottle(now);

  if (!input.bypassCooldown) {
    const last = recentOtpRequests.get(key);
    if (last !== undefined && now - last < OTP_RESEND_COOLDOWN_MS) {
      return {
        ok: false,
        reason: "cooldown",
        retryAfterSeconds: Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - last)) / 1000)),
      };
    }
  }

  await connectToDatabase();
  const user = await ensureOwnerUser(normalizedEmail);

  // Unknown or disabled email: record uniform throttle, do not send email,
  // and return generic success to prevent account enumeration.
  if (user === null || user.disabled === true) {
    if (!input.bypassCooldown) {
      recentOtpRequests.set(key, now);
    }
    return { ok: true, delivered: false };
  }

  if (
    !input.bypassCooldown &&
    user.lastOtpSentAt instanceof Date &&
    now - user.lastOtpSentAt.getTime() < OTP_RESEND_COOLDOWN_MS
  ) {
    recentOtpRequests.set(key, now);
    const remainingMs = OTP_RESEND_COOLDOWN_MS - (now - user.lastOtpSentAt.getTime());
    return {
      ok: false,
      reason: "cooldown",
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  const otp = randomInt(100000, 1000000).toString();
  const otpExpiresAt = new Date(now + OTP_EXPIRY_MS);
  const previous = {
    otpHash: user.otpHash,
    otpExpiresAt: user.otpExpiresAt,
    otpAttempts: user.otpAttempts,
    lastOtpSentAt: user.lastOtpSentAt,
  };

  await UserModel.updateOne(
    { _id: user._id },
    {
      $set: {
        otpHash: sha256(otp),
        otpExpiresAt,
        otpAttempts: 0,
        lastOtpSentAt: new Date(now),
      },
    },
  ).exec();

  if (!input.bypassCooldown) {
    recentOtpRequests.set(key, now);
  }

  const baseOrigin = (appUrl() ?? input.origin ?? "").replace(/\/+$/, "");
  const purpose = input.purpose ?? "login";
  const magicLink =
    purpose === "login" && baseOrigin !== ""
      ? `${baseOrigin}/login?email=${encodeURIComponent(normalizedEmail)}&code=${otp}`
      : undefined;

  try {
    await sendOtpEmail({
      to: normalizedEmail,
      otp,
      expiryMinutes: Math.round(OTP_EXPIRY_MS / 60_000),
      magicLink,
      purpose,
    });
  } catch (sendError) {
    recentOtpRequests.delete(key);
    try {
      const $set: Record<string, unknown> = {};
      const $unset: Record<string, 1> = {};
      for (const field of ["otpHash", "otpExpiresAt", "otpAttempts", "lastOtpSentAt"] as const) {
        if (previous[field] !== undefined && previous[field] !== null) {
          $set[field] = previous[field];
        } else {
          $unset[field] = 1;
        }
      }
      const restore: Record<string, unknown> = {};
      if (Object.keys($set).length > 0) restore.$set = $set;
      if (Object.keys($unset).length > 0) restore.$unset = $unset;
      if (Object.keys(restore).length > 0) {
        await UserModel.updateOne({ _id: user._id }, restore).exec();
      }
    } catch {
      // Best-effort restore
    }
    throw sendError;
  }

  return { ok: true, delivered: true };
}

/**
 * Verifies a 6-digit OTP code for login, clearing OTP state and lockouts on
 * success and enforcing both per-code (5 attempts) and IP/email lockouts.
 */
export async function verifyOtpLogin(
  email: string,
  otp: string,
  ip: string,
): Promise<OtpVerifyOutcome> {
  const normalizedEmail = email.trim().toLowerCase();
  const identifiers = identifiersFor(normalizedEmail, ip);
  const remaining = await lockoutRemainingMs(identifiers);
  if (remaining > 0) {
    return {
      ok: false,
      reason: "locked",
      retryAfterSeconds: Math.max(1, Math.ceil(remaining / 1000)),
    };
  }

  await connectToDatabase();
  const user = await UserModel.findOne({ email: normalizedEmail });
  if (user === null || user.disabled === true || !user.otpHash || !user.otpExpiresAt) {
    await registerFailure(identifiers);
    return { ok: false, reason: user?.disabled ? "disabled" : "invalid" };
  }

  if ((user.otpAttempts ?? 0) >= MAX_LOGIN_ATTEMPTS) {
    await UserModel.updateOne(
      { _id: user._id },
      { $unset: { otpHash: 1, otpExpiresAt: 1 }, $set: { otpAttempts: 0 } },
    ).exec();
    return { ok: false, reason: "locked", retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000) };
  }

  const candidateHash = sha256(otp.trim());
  const expired = Date.now() > new Date(user.otpExpiresAt).getTime();
  const matched = !expired && timingSafeEqualString(candidateHash, user.otpHash);

  if (!matched) {
    await UserModel.updateOne({ _id: user._id }, { $inc: { otpAttempts: 1 } }).exec();
    await registerFailure(identifiers);
    const updatedRemaining = await lockoutRemainingMs(identifiers);
    if (updatedRemaining > 0) {
      return {
        ok: false,
        reason: "locked",
        retryAfterSeconds: Math.max(1, Math.ceil(updatedRemaining / 1000)),
      };
    }
    return { ok: false, reason: "invalid" };
  }

  await clearFailures(identifiers);
  await UserModel.updateOne(
    { _id: user._id },
    {
      $unset: { otpHash: 1, otpExpiresAt: 1 },
      $set: { otpAttempts: 0, lastLoginAt: new Date() },
    },
  ).exec();

  return {
    ok: true,
    principal: {
      id: String(user._id),
      email: user.email,
      name: user.name ?? "",
      role: user.role as RoleKey,
      level: user.accessLevel,
    },
  };
}

/**
 * Verifies a 6-digit OTP code for step-up actions (like exporting .env secrets).
 */
export async function verifyStepUpOtp(email: string, otp: string): Promise<boolean> {
  const normalizedEmail = email.trim().toLowerCase();
  await connectToDatabase();
  const user = await UserModel.findOne({ email: normalizedEmail });
  if (user === null || user.disabled === true || !user.otpHash || !user.otpExpiresAt) {
    return false;
  }
  if ((user.otpAttempts ?? 0) >= MAX_LOGIN_ATTEMPTS) {
    await UserModel.updateOne(
      { _id: user._id },
      { $unset: { otpHash: 1, otpExpiresAt: 1 }, $set: { otpAttempts: 0 } },
    ).exec();
    return false;
  }
  const expired = Date.now() > new Date(user.otpExpiresAt).getTime();
  const matched = !expired && timingSafeEqualString(sha256(otp.trim()), user.otpHash);
  if (!matched) {
    await UserModel.updateOne({ _id: user._id }, { $inc: { otpAttempts: 1 } }).exec();
    return false;
  }
  await UserModel.updateOne(
    { _id: user._id },
    { $unset: { otpHash: 1, otpExpiresAt: 1 }, $set: { otpAttempts: 0 } },
  ).exec();
  return true;
}
