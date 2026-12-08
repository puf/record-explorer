import React from "react";

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export function Pagination(
  { currentPage, totalPages, onPageChange }: PaginationProps,
) {
  const pages = [];
  const showPages = 5;
  let startPage = Math.max(0, currentPage - Math.floor(showPages / 2));
  const endPage = Math.min(totalPages - 1, startPage + showPages - 1);

  if (endPage - startPage < showPages - 1) {
    startPage = Math.max(0, endPage - showPages + 1);
  }

  for (let i = startPage; i <= endPage; i++) {
    pages.push(i);
  }

  return (
    <nav aria-label="Book pages" className="mt-6 flex flex-wrap items-center justify-center gap-2">
      <button
        type="button"
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage === 0}
        className="px-3 py-1 border border-gray-300 rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
      >
        ← Prev
      </button>

      {startPage > 0 && (
        <>
          <button
            type="button"
            onClick={() => onPageChange(0)}
            className="px-3 py-1 border border-gray-300 rounded hover:bg-gray-50"
          >
            1
          </button>
          {startPage > 1 && <span className="text-gray-500">...</span>}
        </>
      )}

      {pages.map((page) => (
        <button
          type="button"
          key={page}
          aria-current={page === currentPage ? "page" : undefined}
          onClick={() => onPageChange(page)}
          className={`px-3 py-1 border rounded ${
            page === currentPage
              ? "bg-blue-600 text-white border-blue-600"
              : "border-gray-300 hover:bg-gray-50"
          }`}
        >
          {page + 1}
        </button>
      ))}

      {endPage < totalPages - 1 && (
        <>
          {endPage < totalPages - 2 && (
            <span className="text-gray-500">...</span>
          )}
          <button
            type="button"
            onClick={() => onPageChange(totalPages - 1)}
            className="px-3 py-1 border border-gray-300 rounded hover:bg-gray-50"
          >
            {totalPages}
          </button>
        </>
      )}

      <button
        type="button"
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage === totalPages - 1}
        className="px-3 py-1 border border-gray-300 rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
      >
        Next →
      </button>
    </nav>
  );
}
