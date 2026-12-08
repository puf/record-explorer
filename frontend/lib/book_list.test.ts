import { test } from "node:test";
import assert from "node:assert/strict";
import type { AtProtoRecord } from "../../shared/types.ts";
import { filterAndSortBooks, getLastActivityAt } from "./book_list.ts";

function book(
  title: string,
  overrides: Partial<AtProtoRecord["value"]> = {},
): AtProtoRecord {
  return {
    uri: `at://did:example/buzz.bookhive.book/${title}`,
    cid: `cid-${title}`,
    value: {
      $type: "buzz.bookhive.book",
      title,
      authors: "Example Author",
      hiveId: `hive-${title}`,
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "buzz.bookhive.defs#wantToRead",
      ...overrides,
    },
  };
}

test("last activity uses the newest available reading timestamp", () => {
  const record = book("Hyperpolitics", {
    createdAt: "2026-08-10T18:33:17.381Z",
    startedAt: "2026-10-13T12:00:00.000Z",
    finishedAt: "2026-10-16T12:00:00.000Z",
    bookProgress: {
      percent: 33,
      updatedAt: "2026-10-15T01:47:00.000Z",
    },
  });

  assert.equal(
    getLastActivityAt(record),
    Date.parse("2026-10-16T12:00:00.000Z"),
  );
});

test("recent activity ignores malformed dates and sorts missing dates last", () => {
  const records = [
    book("No date", { createdAt: "not-a-date" }),
    book("Recent", { startedAt: "2026-10-20T00:00:00.000Z" }),
    book("Older", { startedAt: "2026-09-20T00:00:00.000Z" }),
  ];

  const result = filterAndSortBooks(records, {
    searchQuery: "",
    statusFilter: null,
    sort: "activity-desc",
  });

  assert.deepEqual(result.map((record) => record.value.title), [
    "Recent",
    "Older",
    "No date",
  ]);
});

test("searches title and author case-insensitively before sorting", () => {
  const records = [
    book("Hyperpolitics", { authors: "Anton Jäger" }),
    book("Maskerade", { authors: "Terry Pratchett" }),
    book("Dodger", { authors: "Terry Pratchett" }),
  ];

  const byTitle = filterAndSortBooks(records, {
    searchQuery: "HYPER",
    statusFilter: null,
    sort: "title-asc",
  });
  const byAuthor = filterAndSortBooks(records, {
    searchQuery: "pratchett",
    statusFilter: null,
    sort: "title-asc",
  });

  assert.deepEqual(byTitle.map((record) => record.value.title), [
    "Hyperpolitics",
  ]);
  assert.deepEqual(byAuthor.map((record) => record.value.title), [
    "Dodger",
    "Maskerade",
  ]);
});

test("search tolerates legacy records with missing titles or authors", () => {
  const records = [
    book("Dune", { authors: undefined as unknown as string }),
    {
      ...book("Incomplete record"),
      value: {
        ...book("Incomplete record").value,
        title: undefined,
        authors: undefined,
      },
    } as unknown as AtProtoRecord,
  ];

  const result = filterAndSortBooks(records, {
    searchQuery: "dune",
    statusFilter: null,
    sort: "activity-desc",
  });

  assert.deepEqual(result.map((record) => record.value.title), ["Dune"]);
});

test("combines status filtering with sorting", () => {
  const records = [
    book("Finished later", {
      status: "buzz.bookhive.defs#finished",
      finishedAt: "2026-10-20T00:00:00.000Z",
    }),
    book("Currently reading", {
      status: "buzz.bookhive.defs#reading",
      bookProgress: { updatedAt: "2026-10-21T00:00:00.000Z" },
    }),
    book("Finished earlier", {
      status: "buzz.bookhive.defs#finished",
      finishedAt: "2026-10-10T00:00:00.000Z",
    }),
  ];

  const result = filterAndSortBooks(records, {
    searchQuery: "",
    statusFilter: "buzz.bookhive.defs#finished",
    sort: "finished-desc",
  });

  assert.deepEqual(result.map((record) => record.value.title), [
    "Finished later",
    "Finished earlier",
  ]);
});

test("original PDS order is preserved without mutating the input", () => {
  const records = [book("Zulu"), book("Alpha"), book("Middle")];

  const result = filterAndSortBooks(records, {
    searchQuery: "",
    statusFilter: null,
    sort: "pds",
  });

  assert.notEqual(result, records);
  assert.deepEqual(result.map((record) => record.value.title), [
    "Zulu",
    "Alpha",
    "Middle",
  ]);
  assert.deepEqual(records.map((record) => record.value.title), [
    "Zulu",
    "Alpha",
    "Middle",
  ]);
});

test("reading-first puts current reads by progress ahead of finished books by finish date", () => {
  const reading = "buzz.bookhive.defs#reading";
  const finished = "buzz.bookhive.defs#finished";
  const records = [
    book("Recently added", { createdAt: "2026-12-01" }),
    book("Earlier finish", {
      status: finished, finishedAt: "2026-10-03",
      bookProgress: { updatedAt: "2026-12-05" },
    }),
    book("Reading, unknown date", { status: reading }),
    book("Most recent finish", { status: finished, finishedAt: "2026-11-30" }),
    book("Reading, just started", {
      status: reading, startedAt: "2026-11-21",
      bookProgress: { updatedAt: "not a date" },
    }),
    book("Most recent progress", {
      status: reading, startedAt: "2026-10-02",
      bookProgress: { updatedAt: "2026-11-27" },
    }),
    book("Finished, unknown date", { status: finished }),
  ];
  const sorted = filterAndSortBooks(records, {
    searchQuery: "", statusFilter: null, sort: "reading-first",
  });
  assert.deepEqual(sorted.map(({ value }) => value.title), [
    "Most recent progress", "Reading, just started", "Reading, unknown date",
    "Most recent finish", "Earlier finish", "Finished, unknown date", "Recently added",
  ]);
});
