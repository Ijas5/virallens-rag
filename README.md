# ViralLens

A personal PDF library with page-cited answers. Sign up, upload a text-based PDF, ask a question, then expand a source to compare the answer with the extracted text.

## Run locally

Use Node.js 22.23.3 and npm. The web app and API run locally. Authentication, Postgres, vector search and file storage use Supabase. Gemini generates embeddings and answers. Both services require network access and may charge for usage.

1. Create an empty Supabase project. Run [supabase/setup.sql](supabase/setup.sql) once in the SQL editor. It assumes the vector extension lives in the extensions schema. Keep the documents bucket private. Enable email/password sign-in and set the authentication Site URL to http://localhost:3000 for confirmation links.
2. Copy `backend/.env.example` to `backend/.env`. Set SUPABASE_URL, SUPABASE_ANON_KEY (publishable or anonymous key) and GEMINI_API_KEY. Use a Gemini project with access to gemini-embedding-001 and gemini-3.5-flash-lite. Override GEMINI_EMBEDDING_MODEL or GEMINI_CHAT_MODEL if necessary. Changing embedding models requires re-indexing all documents with a compatible 1,536-dimensional model. Never supply a service-role key.
3. From the repository root, run the following command. It installs missing dependencies from both lockfiles on first launch and starts both development servers.

```sh
npm start
```

Open [ViralLens](http://localhost:3000). Check [API health](http://localhost:5000/api/health) if the browser cannot connect. Stop both servers with Ctrl+C. If ports are occupied, set UI_PORT, FRONTEND_URL and PORT together in backend/.env. After a lockfile change, run `npm --prefix backend ci` and `npm --prefix frontend ci` before restarting.

Create an account and confirm by email if prompted. Upload a PDF under 15 MiB, wait for indexing and ask about a distinctive fact. Replace it with a revised PDF and ask again. Use synthetic data during evaluation. Extracted text goes to Gemini for embedding, and the question and retrieved excerpts go to Gemini for answering.

## Data flow and decisions

- **Identity.** The Next.js and Tailwind frontend sends a bearer token to Express. Express verifies it with Supabase and queries using that user's session. Row-level policies scope documents, versions and chunks by owner. Storage policies restrict paths to a user folder. The SQL retrieval function runs with caller privileges and filters by authenticated user.
- **Ingestion.** PDF.js extracts text by page. Aligned cells are grouped into rows. Chunks span up to 1,000 characters with 150 characters of overlap, keeping page references simple. Gemini embeddings are normalized before storage in pgvector. Processing in the request keeps the implementation small but large files incur sequential model calls and may time out.
- **Retrieval.** Search spans all active documents in the account. The API considers five matches with cosine similarity of at least 0.25. This heuristic can miss relevant passages. The model receives untrusted excerpts and instructions to cite sources. Missing or out-of-range citations trigger a fallback. A valid source number cannot prove the claim, so readers can inspect each passage.
- **Replacement.** A new version gets its own file and chunks. Only after indexing does the API conditionally switch the document's active version. This keeps the old version searchable during a failed update. Search joins on the active version number. Old versions still consume storage until deletion.
- **Deletion.** The API captures owned file paths and deletes the owned document. Foreign keys cascade to versions and embeddings. It then removes the files. A storage outage after the database commit can orphan files. Production needs durable cleanup retries and reconciliation. Backups and provider retention have separate lifecycles.

## Scope and risks

This version targets single-user libraries. It skips team sharing to keep ownership explicit, OCR because scanned text needs separate accuracy checks, and chat history to minimize retained questions. Complex tables, mixed layouts, short snippets and cross-page facts can lose context. Prompt injection remains possible even with citation checks. Sessions live in browser storage and expire without automatic refresh. Before wider release, prioritize authenticated isolation checks, stronger session handling, rate limits, asynchronous indexing and cleanup recovery.

See [testing](TESTING.md), [AI assistance](AI_USAGE.md) and the [demo outline](DEMO.md).
