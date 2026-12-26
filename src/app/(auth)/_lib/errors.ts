type AuthError = { status?: number; code?: string; message?: string } | null | undefined;

const BY_CODE: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "The email or password is incorrect.",
  EMAIL_NOT_VERIFIED: "Your email address is not verified yet. We have sent a fresh verification link; open it, then sign in.",
  USER_ALREADY_EXISTS: "An account with this email may already exist. Try signing in or resetting your password.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with this email may already exist. Try signing in or resetting your password.",
  PASSWORD_TOO_SHORT: "Use at least 12 characters for your password.",
  PASSWORD_TOO_LONG: "Passwords can be at most 128 characters.",
  INVALID_TOKEN: "This reset link is invalid or has expired. Request a new one.",
  INVALID_CODE: "That code is not valid. Check your authenticator app and try again.",
  INVALID_BACKUP_CODE: "That backup code is not valid or was already used.",
  INVALID_TWO_FACTOR_COOKIE: "Your sign-in session expired. Please sign in again.",
  ACCOUNT_TEMPORARILY_LOCKED: "Too many incorrect codes. Wait a few minutes before trying again.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "Too many incorrect attempts. Sign in again to continue.",
  INVALID_PASSWORD: "That password is not correct.",
  TOTP_NOT_ENABLED: "Authenticator app sign-in is not set up for this account.",
  TOTP_ALREADY_ENABLED: "Multi-factor authentication is already enabled.",
};

export function authErrorMessage(error: AuthError, fallback = "Something went wrong. Please try again."): string {
  if (!error) return fallback;
  if (error.status === 429) return "Too many attempts. Please wait a minute and try again.";
  if (error.code && BY_CODE[error.code]) return BY_CODE[error.code]!;
  if (error.status && error.status >= 500) return "The service is temporarily unavailable. Please try again shortly.";
  return fallback;
}
