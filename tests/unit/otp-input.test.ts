import { describe, expect, it } from "vitest";
import {
  OTP_LENGTH,
  clearOtpBoxBefore,
  isOtpComplete,
  otpDigits,
  sanitizeBoxInput,
  setOtpBox,
} from "@/lib/otpInput";

describe("otpInput helpers", () => {
  it("extracts digits and detects completion accurately even with blank padding", () => {
    expect(OTP_LENGTH).toBe(6);
    expect(otpDigits("12a-34 56")).toBe("123456");
    expect(isOtpComplete("1     ")).toBe(false);
    expect(isOtpComplete("12345 ")).toBe(false);
    expect(isOtpComplete("123456")).toBe(true);
  });

  it("writes and clears individual boxes without wiping neighboring digits", () => {
    let state = setOtpBox("", 0, "4");
    expect(state).toBe("4     ");
    state = setOtpBox(state, 1, "2");
    expect(state).toBe("42    ");
    state = clearOtpBoxBefore(state, 2);
    expect(state).toBe("4     ");
    expect(sanitizeBoxInput("9x7")).toBe("7");
  });
});
