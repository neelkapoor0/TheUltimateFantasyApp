import { describe, expect, it } from "vitest";
import { authLinkError, isAuthLinkError } from "./auth-links";

const base = { errorCode: null, error: null, hadCode: false, next: "/onboarding" };

describe("authLinkError", () => {
  it("a sign-up link opened in another browser: the email is confirmed, just sign in", () => {
    expect(authLinkError({ ...base, hadCode: true })).toBe("confirmed");
  });

  it("a password reset opened in another browser needs the original browser", () => {
    expect(authLinkError({ ...base, hadCode: true, next: "/auth/update-password" })).toBe("reset_elsewhere");
  });

  it("expired or reused links", () => {
    expect(authLinkError({ ...base, error: "access_denied", errorCode: "otp_expired" })).toBe("expired");
  });

  it("anything else is a generic bad link", () => {
    expect(authLinkError(base)).toBe("link");
    expect(authLinkError({ ...base, error: "server_error" })).toBe("link");
  });

  it("only known reasons are accepted from the URL", () => {
    expect(isAuthLinkError("confirmed")).toBe(true);
    expect(isAuthLinkError("<script>")).toBe(false);
    expect(isAuthLinkError(null)).toBe(false);
  });
});
