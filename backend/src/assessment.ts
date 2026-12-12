import type { TextContent } from "pdfjs-dist/types/src/display/api.js";

export function extractPageText(items: TextContent["items"]) {
  const words = items.flatMap(item => {
    if (!("str" in item) || !item.str.trim()) return [];
    const [, b, c, , x, y] = item.transform;
    return [{ x, y, width: item.width, height: item.height, text: item.str.trim(),
      horizontal: !b && !c && item.dir === "ltr" }];
  });
  const original = () => words.map(word => word.text).join(" ");
  if (words.some(word => !word.horizontal)) return original();

  // PDF drawing order can run down columns. Group nearby baselines first.
  const lines: (typeof words)[] = [];
  for (const word of [...words].sort((a, b) => b.y - a.y)) {
    const line = lines.at(-1);
    if (line?.[0] && line[0].y - word.y <= Math.min(3, word.height / 4)) line.push(word);
    else lines.push([word]);
  }
  const rows = lines.map(line => {
    line.sort((a, b) => a.x - b.x);
    const cells: { x: number; text: string }[] = [];
    for (const [i, word] of line.entries()) {
      const prev = line[i - 1];
      if (!prev || word.x - prev.x - prev.width > Math.max(6, word.height * 0.8)) {
        cells.push({ x: word.x, text: word.text });
      } else {
        cells.at(-1)!.text += " " + word.text;
      }
    }
    return cells;
  });
  // Preserve drawing order for ordinary prose and two-column articles.
  const table = rows.some((row, i) => {
    const prev = rows[i - 1];
    return prev && row.length >= 2 && prev.length === row.length &&
      (row.length >= 3 || /^[$₹€£+-]?\d/.test(row[1]!.text)) &&
      row.every((cell, j) => Math.abs(cell.x - prev[j]!.x) <= 4);
  });
  return table ? rows.map(row => row.map(cell => cell.text).join(" | ")).join("\n") : original();
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export async function openPdf(buffer: Buffer) {
  try {
    return await getDocument({ data: new Uint8Array(buffer) }).promise;
  } catch (error) {
    if (error instanceof Error && ["InvalidPDFException", "PasswordException", "FormatError"].includes(error.name)) {
      return null;
    }
    throw error;
  }
}

export function validCitations(answer: string, count: number) {
  const labels = answer.match(/\[source\b[^\]]*\]/gi) ?? [];
  return labels.length > 0 && labels.every(label => {
    const match = /^\[Source ([1-9]\d*)\]$/.exec(label);
    return match !== null && Number(match[1]) <= count;
  });
}

export async function deleteOwnedDocument(db: SupabaseClient, userId: string, id: string) {
  const { data: versions, error } = await db.from("document_versions")
    .select("storage_path").eq("document_id", id).eq("user_id", userId);
  if (error) throw error;

  // Capture paths before the database cascades the deletion to versions.
  const paths = (versions ?? []).map(row => row.storage_path as string);
  if (paths.some(path => !path.startsWith(`${userId}/${id}/`))) {
    throw new Error("Unexpected document storage path");
  }
  const { data: deleted, error: deleteError } = await db.from("documents")
    .delete().eq("id", id).eq("user_id", userId).select("id").maybeSingle();
  if (deleteError) throw deleteError;
  if (!deleted) return false;

  if (paths.length) {
    const { error: storageError } = await db.storage.from("documents").remove(paths);
    if (storageError) throw storageError;
  }
  return true;
}
