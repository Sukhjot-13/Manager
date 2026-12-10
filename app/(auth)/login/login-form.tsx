"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import {
  OTP_LENGTH,
  otpDigits,
  isOtpComplete,
  sanitizeBoxInput,
  setOtpBox,
  clearOtpBoxBefore,
} from "@/lib/otpInput";

const MAX_OTP_ATTEMPTS = 5;
const RESEND_COOLDOWN_S = 60;
const OTP_EXPIRY_MS = 10 * 60 * 1000;

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpSentAt, setOtpSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockedOut, setLockedOut] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [shake, setShake] = useState(0);
  const [magicLink, setMagicLink] = useState(false);

  const verifyingRef = useRef(false);
  const magicConsumedRef = useRef(false);
  const boxRefs = useRef<(HTMLInputElement | null)[]>([]);
  const nextPath = params.get("next") ?? "/dashboard";

  const codeExpired = otpSent && otpSentAt > 0 && now - otpSentAt > OTP_EXPIRY_MS;
  const otpComplete = isOtpComplete(otp);

  const handleSendOtp = async (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (response.ok) {
        const ts = Date.now();
        setOtpSent(true);
        setOtp("");
        setOtpSentAt(ts);
        setNow(ts);
        setAttempts(0);
        setLockedOut(false);
        setMagicLink(false);
        setResendIn(RESEND_COOLDOWN_S);
        setTimeout(() => boxRefs.current[0]?.focus(), 50);
        return;
      }

      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        retryAfterSeconds?: number;
      };
      if (response.status === 503) {
        setError(
          "The app is not configured yet — set the missing environment variables (see README § Setup).",
        );
      } else if (response.status === 429) {
        const wait = body.retryAfterSeconds ?? RESEND_COOLDOWN_S;
        setResendIn(wait);
        setError(`Please wait ${wait}s before requesting a new code.`);
      } else if (body.error === "email_delivery_failed") {
        setError("Could not send login code via Brevo. Check your Brevo configuration.");
      } else {
        setError("Please enter a valid email address.");
      }
    } catch {
      setError("Network error while sending code. Please try again.");
    } finally {
      setPending(false);
    }
  };

  const handleVerifyOtp = useCallback(
    async (code: string) => {
      const digits = otpDigits(code);
      if (verifyingRef.current || digits.length !== OTP_LENGTH) return;
      verifyingRef.current = true;
      setPending(true);
      setError("");

      try {
        const response = await fetch("/api/auth/verify-otp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, otp: digits, remember }),
        });

        if (response.ok) {
          const safeNext =
            nextPath.startsWith("/") && !nextPath.startsWith("//")
              ? nextPath
              : "/dashboard";
          router.replace(safeNext);
          router.refresh();
          return;
        }

        const body = (await response.json().catch(() => ({}))) as {
          retryAfterSeconds?: number;
        };
        if (response.status === 503) {
          setError(
            "The app is not configured yet — set the missing environment variables (see README § Setup).",
          );
        } else if (response.status === 429) {
          setLockedOut(true);
          setError(
            `Too many attempts. Try again in ${body.retryAfterSeconds ?? 60}s.`,
          );
        } else {
          const nextAttempt = Math.min(attempts + 1, MAX_OTP_ATTEMPTS);
          setAttempts(nextAttempt);
          setError(
            `Invalid or expired code — attempt ${nextAttempt} of ${MAX_OTP_ATTEMPTS}.`,
          );
        }
        setOtp("");
        setShake((s) => s + 1);
        setTimeout(() => boxRefs.current[0]?.focus(), 50);
      } catch {
        setError("Network error while verifying code. Please try again.");
      } finally {
        setPending(false);
        verifyingRef.current = false;
      }
    },
    [email, remember, nextPath, router, attempts],
  );

  // Magic link: /login?email=…&code=…… — pre-fill and verify once
  useEffect(() => {
    if (magicConsumedRef.current) return;
    const linkEmail = params.get("email");
    const linkCode = otpDigits(params.get("code"));
    if (linkEmail && linkCode.length === OTP_LENGTH) {
      magicConsumedRef.current = true;
      const ts = Date.now();
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMagicLink(true);
      setEmail(linkEmail);
      setOtpSent(true);
      setOtpSentAt(ts);
      setNow(ts);
      setAttempts(0);
      setLockedOut(false);
      setOtp(linkCode);
      const nextQuery = params.get("next")
        ? `?next=${encodeURIComponent(params.get("next") ?? "/dashboard")}`
        : "";
      router.replace(`/login${nextQuery}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // Auto-submit the moment a complete 6-digit code is entered/pasted/linked
  useEffect(() => {
    if (otpSent && otpComplete && !pending && !codeExpired && !lockedOut) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void handleVerifyOtp(otp);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp, otpSent]);

  // Expiry countdown ticker
  useEffect(() => {
    if (!otpSent || codeExpired) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [otpSent, now, codeExpired]);

  // Resend cooldown ticker
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  // Reset shake trigger
  useEffect(() => {
    if (shake === 0) return undefined;
    const timer = setTimeout(() => setShake(0), 500);
    return () => clearTimeout(timer);
  }, [shake]);

  const focusBox = (index: number) => boxRefs.current[index]?.focus();

  const handleBoxChange = (index: number, value: string) => {
    const digits = otpDigits(value);
    if (digits.length > 1) {
      const clipped = digits.slice(0, OTP_LENGTH);
      setOtp(clipped);
      focusBox(Math.min(clipped.length, OTP_LENGTH - 1));
      return;
    }
    const digit = sanitizeBoxInput(value);
    if (!digit && value !== "") return;
    setOtp(setOtpBox(otp, index, digit));
    if (digit && index < OTP_LENGTH - 1) focusBox(index + 1);
  };

  const handleBoxKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Backspace" && !otp[index]?.trim() && index > 0) {
      event.preventDefault();
      setOtp(clearOtpBoxBefore(otp, index));
      focusBox(index - 1);
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const digits = otpDigits(event.clipboardData?.getData("text")).slice(0, OTP_LENGTH);
    if (!digits) return;
    event.preventDefault();
    setOtp(digits);
    focusBox(Math.min(digits.length, OTP_LENGTH - 1));
  };

  if (!otpSent) {
    return (
      <form onSubmit={handleSendOtp} className="space-y-4">
        <Field label="Email" htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700"
          />
          <span>Remember this device for 30 days</span>
        </label>
        {error !== "" ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending} className="w-full">
          <Mail size={14} />
          {pending ? "Sending login code…" : "Send login code"}
        </Button>
      </form>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void handleVerifyOtp(otp);
      }}
      className="space-y-4"
    >
      <div>
        <label
          htmlFor="otp-0"
          className="mb-2 block text-center text-xs font-medium uppercase tracking-wider text-zinc-500"
        >
          Enter 6-digit verification code
        </label>
        <div
          key={shake}
          className={
            shake > 0
              ? "animate-shake flex justify-center gap-2"
              : "flex justify-center gap-2"
          }
          onPaste={handlePaste}
        >
          {Array.from({ length: OTP_LENGTH }).map((_, i) => (
            <input
              key={i}
              id={`otp-${i}`}
              ref={(el) => {
                boxRefs.current[i] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              value={otp[i]?.trim() || ""}
              onChange={(event) => handleBoxChange(i, event.target.value)}
              onKeyDown={(event) => handleBoxKeyDown(i, event)}
              disabled={pending || lockedOut || codeExpired}
              maxLength={i === 0 ? OTP_LENGTH : 1}
              aria-label={`Digit ${i + 1}`}
              className="h-12 w-11 rounded-md border border-zinc-300 bg-white text-center font-mono text-lg font-semibold text-zinc-900 focus:border-zinc-900 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-zinc-100"
            />
          ))}
        </div>
        <p className="mt-3 text-center text-xs text-zinc-500">
          {magicLink ? (
            <>
              Signing you in via email link for{" "}
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {email}
              </span>
            </>
          ) : (
            <>
              If an account exists for{" "}
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {email}
              </span>
              , we sent a 6-digit code via email.
            </>
          )}
        </p>
        <p
          className={`mt-1 text-center font-mono text-xs ${
            codeExpired ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-500"
          }`}
        >
          {codeExpired
            ? "Code expired — request a new one below"
            : `Code expires in ${formatCountdown(otpSentAt + OTP_EXPIRY_MS - now)}`}
        </p>
      </div>

      {error !== "" ? (
        <p role="alert" className="text-center text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      <Button
        type="submit"
        disabled={pending || !otpComplete || lockedOut || codeExpired}
        className="w-full"
      >
        <ShieldCheck size={14} />
        {pending ? "Verifying…" : "Verify & sign in"}
      </Button>

      <div className="space-y-1.5 pt-1 text-center">
        <button
          type="button"
          onClick={() => void handleSendOtp()}
          disabled={pending || resendIn > 0}
          className="block w-full text-xs font-medium text-zinc-600 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOtpSent(false);
            setOtp("");
            setError("");
            setAttempts(0);
            setLockedOut(false);
            setMagicLink(false);
          }}
          className="block w-full text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          ← Use a different email
        </button>
      </div>
    </form>
  );
}
