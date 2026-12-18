import React, { useState } from "react";

export async function startSignIn(progress = false) {
  const response = await fetch(progress ? "/login?progress=1" : "/login", { method: "POST" });
  const data = await response.json();
  if (!response.ok || typeof data.url !== "string") throw new Error(data.error);
  globalThis.location.assign(data.url);
}

export function Login() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function signIn() {
    setLoading(true);
    setError("");
    try {
      await startSignIn();
    } catch {
      setError("Could not start sign-in. Please try again.");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-lg shadow-md p-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Record Explorer</h1>
        <p className="text-gray-600 mb-6">Browse your AT Protocol records.</p>
        {error && (
          <p role="alert" className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded text-sm">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={signIn}
          disabled={loading}
          className="w-full py-3 px-4 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50"
        >
          {loading ? "Opening sign-in…" : "Sign in with Bluesky"}
        </button>
      </div>
    </main>
  );
}
