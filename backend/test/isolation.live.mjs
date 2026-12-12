import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
dotenv.config({ quiet: true });

const env = process.env;
const accounts = ["A", "B"].map(key => ({
  email: env[`TEST_USER_${key}_EMAIL`],
  password: env[`TEST_USER_${key}_PASSWORD`]
}));
if (accounts.some(a => !a.email || !a.password)) {
  console.error("Two confirmed test accounts required. Set TEST_USER_{A,B}_{EMAIL,PASSWORD} in backend/.env.");
  process.exit(1);
}

async function checked(label, request) {
  const { data, error } = await request;
  if (error) throw new Error(`${label} failed (${error.code || error.status || "network error"})`);
  return data;
}

const sessions = [];
async function login(credentials) {
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: randomUUID() }
  });
  const { user } = await checked("Sign in", db.auth.signInWithPassword(credentials));
  sessions.push(db);
  return { db, id: user.id };
}

async function verify(owner, other) {
  const id = randomUUID(), version = randomUUID(), chunk = randomUUID();
  const embedding = Array.from({ length: 1536 }, (_, i) => Number(i === 0));
  const base = { document_id: id, user_id: owner.id };
  const visible = async (client, table, key) =>
    (await checked(table, client.from(table).select("id").eq("id", key))).length > 0;
  const retrieved = async client => (await checked("Vector search", client.rpc("match_document_chunks", {
    query_embedding: embedding, match_count: 5
  }).select("document_id").eq("document_id", id))).some(row => row.document_id === id);

  await checked("Insert fixture", owner.db.from("documents").insert({
    id, title: "Isolation test " + id, user_id: owner.id, active_version: 1
  }));
  try {
    await checked("Insert version", owner.db.from("document_versions").insert({
      ...base, id: version, version_number: 1, status: "active",
      storage_path: owner.id + "/" + id + "/v1.pdf"
    }));
    await checked("Insert chunk", owner.db.from("document_chunks").insert({
      ...base, id: chunk, version_id: version, chunk_index: 0, page_number: 1,
      content: "Synthetic isolation test " + id, embedding
    }));
    for (const [table, key] of [["documents", id], ["document_versions", version], ["document_chunks", chunk]]) {
      if (!await visible(owner.db, table, key)) throw new Error("Owner cannot read " + table);
      if (await visible(other.db, table, key)) throw new Error("Cross-user visibility in " + table);
    }
    if (!await retrieved(owner.db)) throw new Error("Owner retrieval failed");
    if (await retrieved(other.db)) throw new Error("Cross-user retrieval");
    const result = await other.db.from("documents").delete().eq("id", id).select("id");
    if (result.error && result.error.code !== "42501") throw new Error("Deletion check inconclusive");
    if (result.data?.length || !await visible(owner.db, "documents", id)) throw new Error("Cross-user deletion");
  } finally {
    await checked("Clean up " + id, owner.db.from("documents").delete().eq("id", id).eq("user_id", owner.id));
    if (await visible(owner.db, "documents", id)) throw new Error("Cleanup failed for " + id);
  }
}

try {
  const a = await login(accounts[0]);
  const b = await login(accounts[1]);
  if (a.id === b.id) throw new Error("Use distinct test accounts");
  await verify(a, b);
  await verify(b, a);
  console.log("Passed both directions: document, version, chunk, vector retrieval and deletion isolation.");
} finally {
  await Promise.all(sessions.map(db => db.auth.signOut({ scope: "local" })));
}
