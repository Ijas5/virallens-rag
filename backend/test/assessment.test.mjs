import test from "node:test";
import assert from "node:assert/strict";
import { extractPageText, openPdf, validCitations, deleteOwnedDocument } from "../src/assessment.ts";

function word(str, x, y) {
  return { str, transform: [12, 0, 0, 12, x, y], height: 12, width: 45, dir: "ltr" };
}

test("salary rows survive both PDF drawing orders and small baseline offsets", () => {
  const cells = ["Name", "Salary", "Bonus", "Alia", "60000", "3000", "Marco", "85000", "7500"]
    .map((str, i) => word(str, 120 * (i % 3), 700 - 24 * Math.floor(i / 3) + i % 3));
  const expected = "Name | Salary | Bonus\nAlia | 60000 | 3000\nMarco | 85000 | 7500";
  assert.equal(extractPageText(cells), expected);
  assert.equal(extractPageText([0,3,6,1,4,7,2,5,8].map(i => cells[i])), expected);
});

test("two-column prose keeps reading order", () => {
  assert.equal(extractPageText([word("One", 0, 100), word("two", 0, 80),
    word("three", 200, 100), word("four", 200, 80)]), "One two three four");
});

test("truncated PDF with a valid header is rejected", async () => {
  assert.equal(await openPdf(Buffer.from("%PDF-1.4\ntruncated")), null);
});

test("uncited output and nonexistent citations are rejected", () => {
  for (const answer of ["BANANA", "Answer [Source 0]", "Answer [Source 1] [Source 3]", "[Source X]"]) {
    assert.equal(validCitations(answer, 2), false);
  }
});

test("valid source references are accepted", () => {
  assert.equal(validCitations("20 days [Source 1] and 5 holidays [Source 2].", 2), true);
});

function database(deleted, paths) {
  const removed = [];
  return {
    removed,
    storage: { from: () => ({ remove(files) { removed.push(...files); return {}; } }) },
    from(table) {
      const filters = {};
      return {
        select() { return this; },
        delete() { assert.equal(table, "documents"); return this; },
        eq(key, value) { filters[key] = value; return this; },
        maybeSingle() {
          assert.deepEqual(filters, { id: "doc", user_id: "owner" });
          return { data: deleted };
        },
        then(resolve) {
          assert.equal(table, "document_versions");
          assert.deepEqual(filters, { document_id: "doc", user_id: "owner" });
          resolve({ data: paths.map(storage_path => ({ storage_path })) });
        }
      };
    }
  };
}

test("zero deleted rows cannot produce success or remove files", async () => {
  const db = database(null, ["owner/doc/v1.pdf"]);
  assert.equal(await deleteOwnedDocument(db, "owner", "doc"), false);
  assert.deepEqual(db.removed, []);
});

test("foreign storage paths are rejected", async () => {
  const db = database(null, ["other/doc/v1.pdf"]);
  await assert.rejects(deleteOwnedDocument(db, "owner", "doc"), /storage path/);
  assert.deepEqual(db.removed, []);
});

test("successful deletion removes both owned versions", async () => {
  const paths = ["owner/doc/v1.pdf", "owner/doc/v2.pdf"];
  const db = database({ id: "doc" }, paths);
  assert.equal(await deleteOwnedDocument(db, "owner", "doc"), true);
  assert.deepEqual(db.removed, paths);
});
