"use client";

import { useState, Suspense, lazy } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

const SignIn = lazy(() => import("./SignIn"));
const SignUp = lazy(() => import("./SignUp"));

type Mode = "signin" | "signup";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("signin");

  return (
    <div className="min-h-screen bg-ground">
      <nav className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2 text-secondary hover:text-ink transition-colors">
          <ArrowLeft className="h-4 w-4" />
          <span className="text-sm font-medium">Back to Home</span>
        </Link>
        <span className="font-display text-lg font-black tracking-tight text-ink">Aide</span>
      </nav>

      <div className="min-h-screen grid lg:grid-cols-2">
        {/* Brand panel — desktop only */}
        <aside className="hidden lg:flex flex-col justify-center px-12 xl:px-20 py-12 bg-surface border-r border-rule relative overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_rgb(var(--dp-color-accent-rgb)/0.08),_transparent_60%)]" />
          <div className="relative z-10 max-w-lg">
            <p className="text-accent text-xs font-black uppercase tracking-widest mb-4">
              Business management
            </p>
            <h1 className="font-display text-4xl xl:text-5xl font-black tracking-tight text-ink leading-tight mb-6">
              Run your business with calm, clarity and control.
            </h1>
            <p className="text-secondary text-lg leading-relaxed mb-12">
              Aide brings sales, inventory, operations and visibility into one
              focused workspace — built for shops, salons, pharmacies and
              restaurants.
            </p>
            <ul className="space-y-4">
              {[
                { title: "Sales at the counter", desc: "Fast POS, receipts and offline-safe records." },
                { title: "Stock you can trust", desc: "Inventory that reconciles, even offline." },
                { title: "Insights that pay", desc: "Reports and visibility for better decisions." },
              ].map((f) => (
                <li key={f.title} className="flex items-start gap-3">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-accent" />
                  <div>
                    <p className="font-display font-bold text-ink">{f.title}</p>
                    <p className="text-secondary text-sm">{f.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {/* Form panel */}
        <main className="flex items-center justify-center px-4 py-24 sm:px-8">
          <div className="w-full max-w-md">
            <div className="mb-6 text-center lg:hidden md:block hidden sm:block">
              <p className="text-accent text-xs font-black uppercase tracking-widest mb-4">Business management</p>
              <h1 className="font-display text-3xl font-black tracking-tight text-ink leading-tight mb-4">
                Run your business with calm, clarity and control.
              </h1>
            </div>

            <h2 className="font-display text-2xl font-black text-ink mb-1">
              {mode === "signin" ? "Welcome back" : "Create your account"}
            </h2>
            <p className="text-secondary text-sm mb-8">
              {mode === "signin"
                ? "Sign in to your business dashboard."
                : "Set up your business space in under a minute."}
            </p>

            <Suspense fallback={<div className="flex items-center justify-center h-40"><span className="np-spinner w-8 h-8 border-accent" /></div>}>
              <div className="border border-rule bg-surface">
                {mode === "signin" ? (
                  <SignIn onModeChange={setMode} />
                ) : (
                  <SignUp onModeChange={setMode} />
                )}
              </div>
            </Suspense>

            <p className="text-center text-xs text-secondary mt-8 max-w-xs mx-auto">
              Your data stays on this device and syncs when you&apos;re online.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
