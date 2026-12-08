import { STATUS_LABELS } from "../../shared/types.ts";
import type { BookRecord, BookStatus } from "../../shared/types.ts";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function bookTitle(book: BookRecord): string {
  return typeof book.title === "string" && book.title.trim() ? book.title : "Untitled book";
}

export function bookStatusLabel(status: string): string {
  if (typeof status !== "string" || !status.trim()) return "Unknown status";
  return Object.hasOwn(STATUS_LABELS, status) ? STATUS_LABELS[status as BookStatus] : status;
}

export function bookFormatLabel(format?: string): string | undefined {
  switch (format) {
    case "ebook": return "Ebook";
    case "audiobook": return "Audiobook";
    case "hardcover": return "Hardcover";
    case "paperback": return "Paperback";
    default: return typeof format === "string" ? format.trim() || undefined : undefined;
  }
}

export function bookProgressLabel(progress: BookRecord["bookProgress"]): string | undefined {
  const { percent, currentPage, totalPages } = progress ?? {};
  const parts: string[] = [];
  if (typeof percent === "number" && Number.isFinite(percent)) {
    parts.push(`${numberFormat.format(percent)}%`);
  }
  if (typeof currentPage === "number" && Number.isFinite(currentPage)) {
    const page = `Page ${numberFormat.format(currentPage)}`;
    parts.push(typeof totalPages === "number" && Number.isFinite(totalPages)
      ? `${page} of ${numberFormat.format(totalPages)}`
      : page);
  }
  return parts.join(" · ") || undefined;
}

export function bookDateLabel(value?: string): string | undefined {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? dateFormat.format(time) : undefined;
}
