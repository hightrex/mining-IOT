"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    setSubmitting(false);

    if (res.ok) {
      router.push("/");
      router.refresh();
    } else {
      setError("Invalid username or password.");
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-panel-bg px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-lg border border-panel-border bg-panel-surface p-8 shadow-lg"
      >
        <h1 className="mb-1 text-xl font-semibold text-slate-100">
          Site Monitor Login
        </h1>
        <p className="mb-6 text-sm text-slate-400">
          Restricted access — mine site sensor network
        </p>

        <label className="mb-1 block text-sm text-slate-300" htmlFor="username">
          Username
        </label>
        <input
          id="username"
          className="mb-4 w-full rounded border border-panel-border bg-panel-bg px-3 py-2 text-slate-100 outline-none focus:border-status-ok"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          required
        />

        <label className="mb-1 block text-sm text-slate-300" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          type="password"
          className="mb-6 w-full rounded border border-panel-border bg-panel-bg px-3 py-2 text-slate-100 outline-none focus:border-status-ok"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />

        {error && (
          <p className="mb-4 text-sm text-status-alarm" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded bg-status-ok px-4 py-2 font-medium text-panel-bg transition hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </main>
  );
}
