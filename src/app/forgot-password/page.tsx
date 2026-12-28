import { redirect } from "next/navigation";

/**
 * AIDE-06: password reset.
 *
 * This page intentionally redirects rather than implementing a reset flow: the
 * application has no password-reset storage or email transport (see
 * `docs/architecture/gap-register.md`, AUTH-06), and a dead link is worse than
 * a clear one. A real reset flow requires a token table (hashed reset tokens
 * with expiry) plus an outbound email/SMS channel before this route can be
 * enabled — those are launch blockers in their own right.
 */
export default function ForgotPasswordPage() {
  redirect("/login");
}
