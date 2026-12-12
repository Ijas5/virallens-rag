# AI assistance

ChatGPT helped interpret the assessment and propose the database schema. Codex reviewed the implementation, edited the interface and backend, wrote tests and prepared the submission. The application calls Gemini for embeddings and answer generation.

## Main development prompts

These are short excerpts from the development conversation. The surrounding context included the assignment brief and the current implementation.

- “check this test cases”
- “rag assessment summary chat session pls check”
- “change professioal ui”
- “ok now what to do assignment”

The runtime system instruction is in [backend/src/server.ts](backend/src/server.ts) inside the chat route. It limits answers to supplied excerpts, treats document text as untrusted and requests numbered citations.

## A mistake caught in testing

The initial extraction approach assumed the sequence returned by PDF.js preserved a table's visible reading order. A simple salary table appeared correct. A second synthetic PDF drew the same table column by column. The extracted text grouped names together, then salaries, then bonuses. This made attribution unreliable.

The revised extractor uses baselines and horizontal gaps to identify aligned cells. The regression test checks both drawing orders against the same expected rows and checks that two-column prose keeps its reading order. This is a heuristic and still needs testing on irregular layouts.
