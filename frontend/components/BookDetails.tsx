import React, { useEffect, useRef } from "react";
import type { AtProtoRecord } from "../../shared/types.ts";
import { bookDateLabel, bookFormatLabel, bookProgressLabel, bookStatusLabel, bookTitle } from "../lib/book_display.ts";
import { bookSection } from "../lib/book_list.ts";
import { ProgressEditor } from "./ProgressEditor.tsx";

export function BookDetails({ record, canEditProgress, onSaveProgress, onClose }: {
  record: AtProtoRecord;
  canEditProgress: boolean;
  onSaveProgress: (record: AtProtoRecord) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  const book = record.value;
  const reading = bookSection(book) === 0;
  const fields = [
    ["Status", bookStatusLabel(book.status)],
    ["Format", bookFormatLabel(book.format)],
    ["Progress", reading
      ? <ProgressEditor record={record} canEditProgress={canEditProgress} onSave={onSaveProgress} />
      : bookProgressLabel(book.bookProgress)],
    ["Progress updated", bookDateLabel(book.bookProgress?.updatedAt)],
    ["Started", bookDateLabel(book.startedAt)],
    ["Finished", bookDateLabel(book.finishedAt)],
    ["Added", bookDateLabel(book.createdAt)],
    ["Rating", typeof book.stars === "number" && Number.isFinite(book.stars) ? `${book.stars}/10` : undefined],
  ] as const;

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="book-detail-title"
      className="fixed inset-0 m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-lg border border-gray-200 bg-white p-5 text-gray-900 shadow-lg backdrop:bg-gray-900/40 sm:p-6"
    >
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="book-detail-title" className="break-words text-xl font-semibold">{bookTitle(book)}</h2>
          {typeof book.authors === "string" && <p className="mt-1 break-words text-sm text-gray-600">{book.authors}</p>}
        </div>
        <button
          type="button"
          onClick={() => dialog.current?.close()}
          className="rounded-md border border-gray-300 px-3 py-1 text-sm hover:bg-gray-100"
        >
          Close
        </button>
      </header>

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-gray-200 pt-4 text-sm">
        {fields.filter(([, value]) => value).map(([label, value]) => (
          <div key={label} className={`min-w-0 break-words${label === "Progress" && reading ? " col-span-2" : ""}`}>
            <dt className="text-gray-600">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {typeof book.review === "string" && book.review.trim() && (
        <div className="mt-5">
          <h3 className="text-sm font-medium">Review</h3>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700">{book.review}</p>
        </div>
      )}
      {typeof book.hiveId === "string" && book.hiveId && (
        <a
          href={`https://bookhive.buzz/books/${encodeURIComponent(book.hiveId)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-block text-sm font-medium text-blue-800 hover:underline"
        >
          View on BookHive
        </a>
      )}

      <details className="mt-5 border-t border-gray-200 pt-4">
        <summary className="cursor-pointer text-sm font-medium">Record details</summary>
        {record.uri.startsWith("at://") && (
          <a
            href={`https://pdsls.dev/${record.uri}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block text-sm font-medium text-blue-800 hover:underline"
          >
            Open in PDSls
          </a>
        )}
        <dl className="mt-3 space-y-2 text-sm">
          <div><dt className="text-gray-600">AT URI</dt><dd className="break-all font-mono">{record.uri}</dd></div>
          <div><dt className="text-gray-600">CID</dt><dd className="break-all font-mono">{record.cid}</dd></div>
        </dl>
        <pre className="mt-3 max-h-64 overflow-auto rounded-md bg-gray-100 p-3 text-xs" aria-label="Raw record JSON">
          {JSON.stringify(book, null, 2)}
        </pre>
      </details>
    </dialog>
  );
}
