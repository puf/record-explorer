import React, { useEffect, useState } from "react";
import type { AtProtoRecord, OAuthSession } from "../../shared/types.ts";
import { Books } from "./Books.tsx";
import { Login } from "./Login.tsx";

export function App() {
  const [session, setSession] = useState<OAuthSession | null>();
  const [books, setBooks] = useState<AtProtoRecord[]>();
  const [canEditProgress, setCanEditProgress] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadLibrary() {
      try {
        const response = await fetch("/api/auth/session", { signal });
        if (!response.ok) throw new Error("Could not check your sign-in.");
        const account = await response.json() as OAuthSession & { valid: boolean };
        if (signal.aborted) return;
        if (!account.valid) {
          setSession(null);
          return;
        }
        setSession(account);

        const library = await fetch("/api/books", { signal });
        if (signal.aborted) return;
        if (library.status === 401) {
          setSession(null);
          return;
        }
        const data = await library.json();
        if (!library.ok) throw new Error(data.error || "Could not load your books.");
        if (!signal.aborted) {
          setCanEditProgress(data.canEditProgress === true);
          setBooks(data.books);
        }
      } catch (cause) {
        if (!signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Could not load your books.");
        }
      }
    }

    void loadLibrary();
    return () => controller.abort();
  }, []);

  async function signOut() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign-out failed.");
      setBooks(undefined);
      setSession(null);
      setError("");
    } catch {
      setError("Could not sign out. Please try again.");
    }
  }

  function updateBook(saved: AtProtoRecord) {
    setBooks((records) => records?.map((record) => record.uri === saved.uri ? saved : record));
  }

  if (session === null) return <Login />;

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <div className="mx-auto max-w-5xl px-4 pb-12 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 py-5">
          <h1 className="text-xl font-semibold sm:text-2xl">Record Explorer</h1>
          {session && (
            <div className="flex items-center gap-3 text-sm">
              <span className="break-all text-gray-600">@{session.handle}</span>
              <button
                type="button"
                onClick={signOut}
                className="shrink-0 rounded-md px-2 py-1 text-gray-700 hover:bg-gray-200"
              >
                Sign out
              </button>
            </div>
          )}
        </header>
        {error && (
          <p role="alert" className="mt-5 rounded-md border border-red-200 bg-red-50 p-3 text-red-800">
            {error}
          </p>
        )}
        {session && books ? <Books books={books} canEditProgress={canEditProgress} updateBook={updateBook} /> : !error && (
          <p role="status" className="mt-5 text-sm text-gray-600">
            {session ? "Loading books…" : "Checking sign-in…"}
          </p>
        )}
      </div>
    </main>
  );
}
