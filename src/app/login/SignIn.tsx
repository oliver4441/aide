"use client";

import { useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import UiButton from "@/components/ui/UiButton";
import TurnstileWidget, { type TurnstileHandle } from "@/components/ui/TurnstileWidget";

interface SignInProps {
  onModeChange: (m: "signin" | "signup") => void;
}

const inputClass =
  "w-full px-4 py-3 border-b border-rule bg-transparent text-ink font-reading text-base focus:outline-none focus:border-ink";

export default function SignIn({ onModeChange }: SignInProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaCheckedEmail, setMfaCheckedEmail] = useState("");
  const turnstileRef = useRef<TurnstileHandle | null>(null);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (captchaError) {
      setError(captchaError);
      return;
    }

    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !captchaToken) {
      setError("Please complete the security check.");
      return;
    }

    // Discover whether this account has a second factor. The endpoint is
    // generic for unknown emails and reveals no secret material.
    if (!mfaRequired && mfaCheckedEmail !== email) {
      try {
        const statusRes = await fetch("/api/auth/mfa/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const status = await statusRes.json().catch(() => ({ mfaRequired: false }));
        setMfaCheckedEmail(email);
        if (status.mfaRequired) {
          setMfaRequired(true);
          setError("Enter the six-digit code from your authenticator app.");
          return;
        }
      } catch {
        // If the pre-flight is unavailable, fall through to normal sign-in;
        // the server still enforces MFA and will reject a code-less attempt.
      }
    }

    setLoading(true);

    const result = await signIn("credentials", {
      email,
      password,
      captchaToken: captchaToken ?? "",
      captchaAction: "login",
      mfaCode: mfaRequired ? mfaCode.replace(/\s/g, "") : "",
      redirect: false,
    });

    setLoading(false);
    turnstileRef.current?.reset();
    setCaptchaToken(null);
    setMfaCode("");

    if (result?.error) {
      setError(mfaRequired ? "Invalid code or password." : "Invalid email or password.");
      return;
    }

    router.push("/dashboard");
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="px-6 pt-2 pb-6 space-y-4">
      <div>
        <label className="block text-xs font-bold text-secondary mb-1" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setMfaRequired(false);
            setMfaCode("");
            setMfaCheckedEmail("");
          }}
          required
          autoComplete="email"
          className={inputClass}
          placeholder="you@example.com"
        />
      </div>

      <div>
        <label className="block text-xs font-bold text-secondary mb-1" htmlFor="password">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className={`${inputClass} pr-12`}
            placeholder="••••••••"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-ink"
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mfaRequired && (
        <div>
          <label className="block text-xs font-bold text-secondary mb-1" htmlFor="mfaCode">
            Authenticator code
          </label>
          <div className="relative">
            <input
              id="mfaCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={10}
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              required
              className={inputClass}
              placeholder="000000 or backup code"
            />
            <ShieldCheck className="absolute right-3 top-1/2 -translate-y-1/2 h-5 w-5 text-secondary" />
          </div>
          <p className="text-xs text-secondary mt-1">
            Enter a six-digit code from your app, or one of your backup codes.
          </p>
        </div>
      )}

      <TurnstileWidget
        action="login"
        onToken={(token) => {
          setCaptchaToken(token);
          if (token) setCaptchaError("");
        }}
        onError={(code) => {
          setCaptchaToken(null);
          setCaptchaError(
            code
              ? "Security check failed. Please refresh the page and try again."
              : "Security check is unavailable. Please check your connection and try again."
          );
        }}
        handleRef={turnstileRef}
      />

      <UiButton type="submit" disabled={loading} loading={loading} className="w-full">
        {loading ? "Signing in..." : "Sign In"}
      </UiButton>

      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onModeChange("signup")} className="text-xs font-bold text-secondary hover:text-ink hover:underline">
          New here? Create an account
        </button>
        <a
          href="/forgot-password"
          className="text-xs font-bold text-secondary hover:text-ink hover:underline"
        >
          Forgot password?
        </a>
      </div>

      {/* Google OAuth */}
      <div className="relative flex items-center gap-3">
        <div className="flex-1 h-px bg-rule" />
        <span className="text-xs text-secondary font-bold">or</span>
        <div className="flex-1 h-px bg-rule" />
      </div>

      <button
        type="button"
        onClick={() => signIn("google", { callbackUrl: "/dashboard" })}
        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 border border-rule bg-ground text-ink font-bold text-sm hover:bg-surface transition-colors"
        disabled={loading}
      >
        <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.97 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
        </svg>
        <span>Continue with Google</span>
      </button>
    </form>
  );
}
