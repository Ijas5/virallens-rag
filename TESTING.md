# Verification guide

After initial setup run `npm test` from the root for eight offline checks. Run `npm run build` for both production builds. Stop the dev servers before building.

## Live account isolation

Use a dedicated test project. Set TEST_USER_A_EMAIL, TEST_USER_A_PASSWORD, TEST_USER_B_EMAIL and TEST_USER_B_PASSWORD in backend/.env for two distinct confirmed test users. Run `npm --prefix backend run test:isolation`.

The test signs in as both accounts, creates a synthetic document, version and chunk, checks owner visibility and retrieval, checks the other user's reads and deletion, then reverses roles. Cleanup runs in a finally block and relies on database cascades. This test operates on Supabase directly. It does not upload files or exercise storage policies. Remove the test credentials afterward.

## Evidence and remaining checks

| Scenario | Evidence | Remaining check |
|---|---|---|
| Signup and authentication | Empty signup/login returned 400. Anonymous document and chat requests returned 401. | Confirm two new accounts and test session expiry. |
| PDF ingestion | Two generated 100-page PDFs produced 100 correctly numbered chunks each with simulated services. | Measure real indexing cost and latency. |
| Table reconstruction | Row-first and column-first examples preserved salary and bonus associations. | Check a real report with merged cells. |
| Grounding | Live Gemini answered salary and leave questions with citations and declined an unsupported budget question using supplied excerpts. | Verify retrieval and citations through the full UI. |
| Untrusted text | One live example ignored a command embedded in a policy. Offline tests reject missing and invalid citations. | Test additional adversarial text with plausible citations. |
| Invalid input | Truncated PDF and textless PDF returned 422 in isolated route tests. | Check password-protected files. |
| Replacement | Simulated embedding failure returned 503 and requested cleanup without changing the active version. | Replace 20 days with 25 days and confirm only the revised policy is cited. |
| Privacy and deletion | Anonymous checks showed zero visible rows. Offline checks reject foreign paths and zero-row deletion. | Run the two-account test. Check private files separately and verify deletion in Storage. |

The earlier live checks used the development project. They do not validate a fresh installation of the included SQL.
