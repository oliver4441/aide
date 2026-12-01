"use client";

import { useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, User, Briefcase, Mail } from "lucide-react";
import UiButton from "@/components/ui/UiButton";
import TurnstileWidget, { type TurnstileHandle } from "@/components/ui/TurnstileWidget";

interface SignUpProps {
  onModeChange: (m: "signin" | "signup") => void;
}

const inputClass =
  "w-full px-4 py-3 border-b border-rule bg-transparent text-ink font-reading text-base focus:outline-none focus:border-ink";

export default function SignUp({ onModeChange }: SignUpProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState("");
  const turnstileRef = useRef<TurnstileHandle | null>(null);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !captchaToken) {
      setError("Please complete the security check.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          businessName: businessName || undefined,
          captchaToken,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLoading(false);
        setError(data.error || "Could not create your account.");
        turnstileRef.current?.reset();
        setCaptchaToken(null);
        return;
      }
    } catch {
      setLoading(false);
      setError("Could not create your account. Please try again.");
      turnstileRef.current?.reset();
      setCaptchaToken(null);
      return;
    }

    let loginToken = captchaToken;
    if (turnstileRef.current) {
      turnstileRef.current.reset();
      loginToken = await turnstileRef.current.nextToken();
      setCaptchaToken(loginToken);
    }

    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !loginToken) {
      setLoading(false);
      setError("Security check expired. Please sign in again.");
      return;
    }

    const result = await signIn("credentials", {
      email,
      password,
      captchaToken: loginToken ?? "",
      captchaAction: "signup",
      redirect: false,
    });

    setLoading(false);
    turnstileRef.current?.reset();
    setCaptchaToken(null);

    if (result?.error) {
      setError(result.error || "Something went wrong.");
      return;
    }

    router.push("/dashboard");
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="px-6 pt-2 pb-6 space-y-4">
      <div>
        <label className="block text-xs font-bold text-secondary mb-1" htmlFor="name">
          Your name
        </label>
        <div className="relative">
          <User className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-4 text-secondary" />
          <input
            id="name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="name"
            className={`${inputClass} pl-6`}
            placeholder="Jane Wanjiru"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold text-secondary mb-1" htmlFor="signup-email">
          Email
        </label>
        <div className="relative">
          <Mail className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-4 text-secondary" />
          <input
            id="signup-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            className={`${inputClass} pl-6`}
            placeholder="you@example.com"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold text-secondary mb-1" htmlFor="signup-password">
          Password
        </label>
        <div className="relative">
          <input
            id="signup-password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className={`${inputClass} pr-12`}
            placeholder="At least 8 characters"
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
        <p className="text-xs text-secondary mt-1">Must be at least 8 characters</p>
      </div>

      <div>
        <label className="block text-xs font-bold text-secondary mb-1" htmlFor="businessName">
          Business name <span className="font-normal text-muted">(optional)</span>
        </label>
        <div className="relative">
          <Briefcase className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-4 text-secondary" />
          <input
            id="businessName"
            type="text"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            autoComplete="organization"
            className={`${inputClass} pl-6`}
            placeholder="Wanjiru General Shop"
          />
        </div>
      </div>

      <TurnstileWidget
        action="signup"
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
        {loading ? "Creating account..." : "Create Account"}
      </UiButton>

      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onModeChange("signin")} className="text-xs font-bold text-secondary hover:text-ink hover:underline">
          Already have an account? Sign in
        </button>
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

      <p className="text-center text-xs text-secondary mt-2">
        By creating an account, you agree to our{" "}
        <span className="font-bold text-secondary hover:text-ink hover:underline cursor-pointer">
          Terms of Service
        </span>{" "}
        and{" "}
        <span className="font-bold text-secondary hover:text-ink hover:underline cursor-pointer">
          Privacy Policy
        </span>.
      </p>
    </form>
  );
}
