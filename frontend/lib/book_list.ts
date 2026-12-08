import type { AtProtoRecord, BookRecord, BookStatus } from "../../shared/types.ts";

export type BookSort =
  | "reading-first"
  | "activity-desc"
  | "finished-desc"
  | "started-desc"
  | "added-desc"
  | "title-asc"
  | "title-desc"
  | "author-asc"
  | "author-desc"
  | "pds";

export const BOOK_SORT_OPTIONS: Array<{ value: BookSort; label: string }> = [
  { value: "reading-first", label: "Reading, then finished" },
  { value: "activity-desc", label: "Recent reading activity" },
  { value: "finished-desc", label: "Recently finished" },
  { value: "started-desc", label: "Recently started" },
  { value: "added-desc", label: "Recently added" },
  { value: "title-asc", label: "Title A–Z" },
  { value: "title-desc", label: "Title Z–A" },
  { value: "author-asc", label: "Author A–Z" },
  { value: "author-desc", label: "Author Z–A" },
  { value: "pds", label: "Original PDS order" },
];

interface FilterAndSortOptions {
  searchQuery: string;
  statusFilter: BookStatus | null;
  sort: BookSort;
}

const bookCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function timestamp(value?: string): number {
  if (!value) return Number.NEGATIVE_INFINITY;

  const result = Date.parse(value);
  return Number.isFinite(result) ? result : Number.NEGATIVE_INFINITY;
}

function stringOrEmpty(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function getLastActivityAt(record: AtProtoRecord): number {
  const book = record.value;

  return Math.max(
    timestamp(book.createdAt),
    timestamp(book.startedAt),
    timestamp(book.finishedAt),
    timestamp(book.bookProgress?.updatedAt),
  );
}

export const BOOK_SECTIONS = ["Currently reading", "Finished", "Other books"];

export function bookSection(book: BookRecord): number {
  switch (book.status) {
    case "buzz.bookhive.defs#reading": return 0;
    case "buzz.bookhive.defs#finished": return 1;
    default: return 2;
  }
}

export function bookListDate(book: BookRecord): { label: string; value?: string } {
  switch (book.status) {
    case "buzz.bookhive.defs#reading": {
      const updatedAt = book.bookProgress?.updatedAt;
      return Number.isFinite(timestamp(updatedAt))
        ? { label: "Progress updated", value: updatedAt }
        : { label: "Started", value: book.startedAt };
    }
    case "buzz.bookhive.defs#finished":
      return { label: "Finished", value: book.finishedAt };
    default:
      return { label: "Added", value: book.createdAt };
  }
}

function compareBooks(
  first: AtProtoRecord,
  second: AtProtoRecord,
  sort: BookSort,
): number {
  const titleComparison = bookCollator.compare(
    stringOrEmpty(first.value.title),
    stringOrEmpty(second.value.title),
  );

  switch (sort) {
    case "reading-first":
      return bookSection(first.value) - bookSection(second.value) ||
        timestamp(bookListDate(second.value).value) - timestamp(bookListDate(first.value).value) ||
        titleComparison;
    case "activity-desc":
      return getLastActivityAt(second) - getLastActivityAt(first) ||
        titleComparison;
    case "finished-desc":
      return timestamp(second.value.finishedAt) -
          timestamp(first.value.finishedAt) || titleComparison;
    case "started-desc":
      return timestamp(second.value.startedAt) -
          timestamp(first.value.startedAt) || titleComparison;
    case "added-desc":
      return timestamp(second.value.createdAt) -
          timestamp(first.value.createdAt) || titleComparison;
    case "title-asc":
      return titleComparison;
    case "title-desc":
      return -titleComparison;
    case "author-asc":
      return bookCollator.compare(
        stringOrEmpty(first.value.authors),
        stringOrEmpty(second.value.authors),
      ) || titleComparison;
    case "author-desc":
      return bookCollator.compare(
        stringOrEmpty(second.value.authors),
        stringOrEmpty(first.value.authors),
      ) || titleComparison;
    case "pds":
      return 0;
  }
}

export function filterAndSortBooks(
  books: AtProtoRecord[],
  options: FilterAndSortOptions,
): AtProtoRecord[] {
  const query = options.searchQuery.trim().toLocaleLowerCase();
  const matchingBooks = books.filter((record) => {
    const book = record.value;

    if (options.statusFilter && book.status !== options.statusFilter) {
      return false;
    }

    if (!query) return true;

    return stringOrEmpty(book.title).toLocaleLowerCase().includes(query) ||
      stringOrEmpty(book.authors).toLocaleLowerCase().includes(query);
  });

  if (options.sort === "pds") return matchingBooks;

  return matchingBooks.sort((first, second) =>
    compareBooks(first, second, options.sort)
  );
}
