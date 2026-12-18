import React, { useId, useState } from "react";
import type { AtProtoRecord, ProgressUnit } from "../../shared/types.ts";
import { startSignIn } from "./Login.tsx";

const control = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm";
const action = "rounded-md px-2 py-1.5 text-sm font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50";

export function ProgressEditor({ record, canEditProgress, onSave }: {
  record: AtProtoRecord;
  canEditProgress: boolean;
  onSave: (record: AtProtoRecord) => void;
}) {
  const book = record.value;
  const inputId = useId();
  const hasPage = book.bookProgress?.currentPage !== undefined;
  const hasPercent = book.bookProgress?.percent !== undefined;
  const initialUnit = hasPage === hasPercent
    ? (book.format === "audiobook" ? "percent" : "page")
    : (hasPage ? "page" : "percent");
  const progressAt = (unit: ProgressUnit) =>
    unit === "page" ? book.bookProgress?.currentPage : book.bookProgress?.percent;
  const [unit, setUnit] = useState<ProgressUnit>(initialUnit);
  const [draft, setDraft] = useState(String(progressAt(initialUnit) ?? ""));
  const [busy, setBusy] = useState(false);
  const [needsAuthorization, setNeedsAuthorization] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const canSave = canEditProgress && !needsAuthorization;

  const value = Number(draft);
  const totalPages = book.bookProgress?.totalPages;
  const minimum = unit === "page" ? 1 : 0;
  const maximum = unit === "page"
    ? (typeof totalPages === "number" && Number.isSafeInteger(totalPages) && totalPages > 0 ? totalPages : undefined)
    : 100;
  const valid = draft.trim() !== "" && Number.isSafeInteger(value) && value >= minimum &&
    (maximum === undefined || value <= maximum);
  const rawId = book.identifiers?.goodreadsId;
  const edition = typeof rawId === "string" && /^[0-9]+$/.test(rawId);
  const query = [book.title, book.authors].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const goodreads = edition
    ? `https://www.goodreads.com/book/show/${rawId}`
    : `https://www.goodreads.com/search?${new URLSearchParams({ q: query })}`;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave || !valid || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const rkey = record.uri.slice(record.uri.lastIndexOf("/") + 1);
      const response = await fetch(`/api/books/${encodeURIComponent(rkey)}/progress`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cid: record.cid, unit, value }),
      });
      const data = await response.json().catch(() => null);
      if (response.status === 401 || response.status === 403) setNeedsAuthorization(true);
      if (!response.ok || !data?.record) throw new Error(data?.error ?? "Could not save progress.");
      onSave(data.record);
      setMessage("Progress saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save progress.");
    } finally {
      setBusy(false);
    }
  }

  async function authorize() {
    setBusy(true);
    setError("");
    try {
      await startSignIn(true);
    } catch {
      setError("Could not start BookHive authorization. Please try again.");
      setBusy(false);
    }
  }

  async function copyProgress() {
    setMessage("");
    setError("");
    try {
      await navigator.clipboard.writeText(String(value));
      setMessage(unit === "page" ? `Copied page ${value}.` : `Copied ${value}%.`);
    } catch {
      setError(`Clipboard unavailable. Copy ${value} from the progress field.`);
    }
  }

  return (
    <details className="mt-1 text-sm sm:col-span-3">
      <summary className="inline-flex cursor-pointer font-medium text-blue-800 hover:underline">
        {canEditProgress ? "Edit progress" : "Progress options"}
      </summary>
      <form onSubmit={save} className="mt-2 space-y-2 rounded-md bg-gray-50 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1">Unit
            <select className={control} value={unit} disabled={busy} onChange={(event) => {
              const next = event.currentTarget.value as ProgressUnit;
              setUnit(next);
              setDraft(String(progressAt(next) ?? ""));
              setMessage("");
              setError("");
            }}>
              <option value="page">Page</option>
              <option value="percent">Percentage</option>
            </select>
          </label>
          <label htmlFor={inputId} className="grid gap-1">
            {unit === "page" ? "Page number" : "Percentage"}
            <input
              id={inputId} type="number" inputMode="numeric" step={1} min={minimum} max={maximum}
              value={draft} disabled={busy} className={`${control} w-28`}
              onChange={(event) => { setDraft(event.currentTarget.value); setMessage(""); setError(""); }}
            />
          </label>
          {canSave ? (
            <button type="submit" className={action} disabled={busy || !valid}>
              {busy ? "Saving…" : "Save progress"}
            </button>
          ) : (
            <button type="button" className={action} disabled={busy} onClick={authorize}>
              Authorize BookHive edits
            </button>
          )}
        </div>
        {valid ? (
          <a href={goodreads} target="_blank" rel="noopener noreferrer" onClick={copyProgress} className={`inline-block ${action}`}>
            Copy progress and open Goodreads
          </a>
        ) : (
          <button type="button" disabled className={action}>Copy progress and open Goodreads</button>
        )}
        {!edition && <p className="text-xs text-gray-600">Goodreads will search by title and author.</p>}
        {message && <p role="status" className="text-green-800">{message}</p>}
        {error && <p role="alert" className="text-red-800">{error}</p>}
      </form>
    </details>
  );
}
