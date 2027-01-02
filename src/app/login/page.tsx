"use client";

import { useState, Suspense, lazy } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import "./login.css";

const SignIn = lazy(() => import("./SignIn"));
const SignUp = lazy(() => import("./SignUp"));

type Mode = "signin" | "signup";

const POINTS = [
  { title: "Everyday operations", copy: "Fast POS, receipts, stock and low-stock alerts." },
  { title: "Financial clarity", copy: "Double-entry books, invoices, statements and reports." },
  { title: "Always available", copy: "Works offline and syncs when you reconnect." },
];

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("signin");

  return (
    <div className="fl-auth">
      <header className="fl-auth-topbar">
        <Link href="/" className="fl-auth-brand" aria-label="Aide home">
          <span className="fl-auth-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpg" alt="Aide logo" width="40" height="40" />
          </span>
          <span className="fl-auth-wordmark">Aide<span>.</span></span>
        </Link>
        <Link href="/" className="fl-auth-back">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to home
        </Link>
      </header>

      <div className="fl-auth-grid">
        {/* Brand panel — desktop only */}
        <aside className="fl-auth-aside">
          <div className="fl-auth-aside-inner">
            <p className="fl-auth-kicker">Business management</p>
            <p className="fl-auth-aside-title">
              Run your business. <em>Understand every number.</em>
            </p>
            <p className="fl-auth-aside-copy">
              Aide brings sales, inventory, accounting and reporting into one connected
              workspace — online or offline.
            </p>
            <ul className="fl-auth-points">
              {POINTS.map((point) => (
                <li key={point.title}>
                  <div>
                    <p className="fl-auth-point-title">{point.title}</p>
                    <p className="fl-auth-point-copy">{point.copy}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="fl-auth-aside-foot">Sow · Tend · Harvest</p>
          </div>
        </aside>

        {/* Form panel */}
        <main className="fl-auth-main">
          <div className="fl-auth-panel">
            <p className="fl-auth-kicker fl-auth-mobile-only">Business management</p>
            <h1 className="fl-auth-title">
              {mode === "signin" ? "Welcome back" : "Create your account"}
            </h1>
            <p className="fl-auth-sub">
              {mode === "signin"
                ? "Sign in to your business dashboard."
                : "Set up your business space in under a minute."}
            </p>

            <Suspense
              fallback={
                <div style={{ display: "flex", justifyContent: "center", padding: "2.5rem 0" }}>
                  <span className="fl-auth-spinner" aria-label="Loading" />
                </div>
              }
            >
              <div className="fl-auth-card">
                {mode === "signin" ? (
                  <SignIn onModeChange={setMode} />
                ) : (
                  <SignUp onModeChange={setMode} />
                )}
              </div>
            </Suspense>

            <p className="fl-auth-foot">
              Your data stays on this device and syncs when you&apos;re online.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}