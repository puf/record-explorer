import React, { useMemo, useState } from "react";
import { STATUS_LABELS } from "../../shared/types.ts";
import type { AtProtoRecord, BookStatus } from "../../shared/types.ts";
import { bookDateLabel, bookFormatLabel, bookProgressLabel, bookStatusLabel, bookTitle } from "../lib/book_display.ts";
import { BOOK_SECTIONS, BOOK_SORT_OPTIONS, bookListDate, bookSection, filterAndSortBooks } from "../lib/book_list.ts";
import type { BookSort } from "../lib/book_list.ts";
import { BookDetails } from "./BookDetails.tsx";
import { ProgressEditor } from "./ProgressEditor.tsx";
import { Pagination } from "./Pagination.tsx";

const BOOKS_PER_PAGE = 50;
const controlClass = "mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600";

export function Books({ books, canEditProgress, updateBook }: {
  books: AtProtoRecord[];
  canEditProgress: boolean;
  updateBook: (record: AtProtoRecord) => void;
}) {
  const [selected, setSelected] = useState<AtProtoRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<BookStatus | null>(null);
  const [sort, setSort] = useState<BookSort>("reading-first");
  const [page, setPage] = useState(0);

  const matches = useMemo(() => filterAndSortBooks(books, { searchQuery, statusFilter, sort }),
    [books, searchQuery, statusFilter, sort]);
  const totalPages = Math.ceil(matches.length / BOOKS_PER_PAGE);
  const pageBooks = matches.slice(page * BOOKS_PER_PAGE, (page + 1) * BOOKS_PER_PAGE);
  const sections = sort === "reading-first" && !statusFilter
    ? BOOK_SECTIONS.map((heading, index) => ({
      heading,
      books: pageBooks.filter(({ value }) => bookSection(value) === index),
    }))
    : [{ heading: undefined, books: pageBooks }];

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-2xl font-semibold">Books</h2>
        <p className="text-sm text-gray-600">
          {matches.length === books.length ? books.length : `${matches.length} of ${books.length}`} books
        </p>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">
          Search
          <input
            type="search"
            value={searchQuery}
            placeholder="Title or author"
            onChange={(event) => { setSearchQuery(event.currentTarget.value); setPage(0); }}
            className={controlClass}
          />
        </label>
        <label className="text-sm font-medium">
          Status
          <select
            value={statusFilter ?? ""}
            onChange={(event) => { setStatusFilter((event.currentTarget.value || null) as BookStatus | null); setPage(0); }}
            className={controlClass}
          >
            <option value="">All books</option>
            {Object.entries(STATUS_LABELS).map(([status, label]) =>
              <option key={status} value={status}>{label}</option>
            )}
          </select>
        </label>
        <label className="text-sm font-medium">
          Sort by
          <select
            value={sort}
            onChange={(event) => { setSort(event.currentTarget.value as BookSort); setPage(0); }}
            className={controlClass}
          >
            {BOOK_SORT_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>

      {matches.length === 0 ? (
        <p role="status" className="mt-8 text-sm text-gray-600">
          {books.length ? "No books match your search and filter." : "No BookHive records in your library yet."}
        </p>
      ) : sections.filter(({ books }) => books.length).map(({ heading, books }) => (
        <section key={heading ?? "results"} aria-label={heading ?? "Book results"} className="mt-6">
          {heading && <h3 className="mb-2 text-base font-semibold">{heading}</h3>}
          <ul className="divide-y divide-gray-200 rounded-md border border-gray-200 bg-white">
            {books.map((record) => (
              <BookRow
                key={record.uri}
                record={record}
                canEditProgress={canEditProgress}
                updateBook={updateBook}
                showStatus={heading === "Other books" || (!heading && !statusFilter)}
                open={() => setSelected(record)}
              />
            ))}
          </ul>
        </section>
      ))}

      {totalPages > 1 && <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />}
      {selected && <BookDetails record={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function BookRow({ record, showStatus, open, canEditProgress, updateBook }: {
  record: AtProtoRecord;
  showStatus: boolean;
  open: () => void;
  canEditProgress: boolean;
  updateBook: (record: AtProtoRecord) => void;
}) {
  const book = record.value;
  const reading = bookSection(book) === 0;
  const progress = reading ? bookProgressLabel(book.bookProgress) : undefined;
  const { label, value } = bookListDate(book);
  const date = bookDateLabel(value);
  const format = bookFormatLabel(book.format);
  const author = typeof book.authors === "string" ? book.authors.trim() : "";

  return (
    <li className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,10rem)] sm:items-baseline">
      <div className="min-w-0">
        <button
          type="button"
          onClick={open}
          className="break-words text-left text-sm font-semibold text-blue-800 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {bookTitle(book)}
        </button>
        {author && <p className="break-words text-sm text-gray-600">{author}</p>}
      </div>
      {(format || progress || showStatus) && (
        <div className="break-words text-sm text-gray-700">
          {[format, progress].filter(Boolean).join(" · ")}
          {showStatus && <p className="text-gray-600">{bookStatusLabel(book.status)}</p>}
        </div>
      )}
      {date && (
        <p className="text-sm text-gray-600 sm:col-start-3">
          {label} <time dateTime={value} className="whitespace-nowrap">{date}</time>
        </p>
      )}
      {reading && (
        <ProgressEditor record={record} canEditProgress={canEditProgress} onSave={updateBook} />
      )}
    </li>
  );
}
