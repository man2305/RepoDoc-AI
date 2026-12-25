# RepoDoc-AI — Repository Intelligence & Documentation

RepoDoc-AI analyzes public GitHub repositories, generates project documentation, and answers questions about indexed source code with file and line references.

## Features

- Repository ingestion from public GitHub repositories, with tech stack, folder structure, API route and environment-variable detection.
- One AI-generated README with a factual static fallback, manual editing, download and GitHub pull-request export.
- Codebase Q&A using Gemini embeddings, MongoDB Atlas Vector Search and keyword search.
- Hybrid retrieval using reciprocal rank fusion, bounded exact-identifier boosts and overlapping-chunk deduplication.
- Workspace-scoped access keys, secret redaction, untrusted-evidence prompt separation, and source citation validation.
- WebSocket analysis progress and SSE chat status/evidence and final answer.

## Architecture

```mermaid
flowchart TD
  UI[React + Vite] --> API[Node.js + Express]
  API --> ANALYSIS[Static repository analysis]
  ANALYSIS --> DOC[README generation]
  DOC --> LLM[Groq API]
  API --> INDEX[Source code chunking]
  INDEX --> EMB[Gemini embeddings]
  EMB --> DB[(MongoDB Atlas)]
  API --> SEARCH[Authorized hybrid retrieval]
  SEARCH --> DB
  SEARCH --> LLM
  LLM --> GUARD[Validate cited evidence]
  GUARD --> UI
```

Express calls the Groq REST API directly. There is no separate Python service.
One bounded completion produces README overview, features and usage. For a
question, the backend sends retrieved evidence to Groq and releases only a
complete, citation-checked response. Without an index, Q&A uses README evidence.

## Getting started

1. Install Node.js 22+.
2. Copy `backend/.env.example` to `backend/.env` and configure `GROQ_API_KEY`. Configure Atlas and `GEMINI_API_KEY` for codebase Q&A as described in [Atlas setup](docs/ATLAS_SETUP.md).
3. In separate terminals:

   ```bash
   cd backend
   npm ci
   npm run dev
   ```

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

Without an LLM key, static documentation remains available. Without the Atlas and
Gemini configuration, source-code retrieval is disabled. Do not commit credentials.

## Tests and evaluation

```bash
cd backend && npm test
cd ../frontend && npm test && npm run build
```

Tests use mocked external providers. No paid API calls are required. The frozen
25-question benchmark measures Precision@5, Recall@5, MRR and citation/abstention
observations. Live evaluation is explicitly separate and limited to at most 100
Groq chat attempts; there are no automatic retries.

See [Evaluation report](docs/EVALUATION_REPORT.md) for historical results and
current validation status, and [Engineering decisions](docs/ENGINEERING_DECISIONS.md)
for the trade-offs.

## Limits and security

- Portfolio demo, not a production multi-tenant service. Workspace access uses short-lived bearer credentials, not end-user authentication.
- Regex secret redaction and prompt separation are best effort. Never submit sensitive private code to an untrusted deployment.
- Source chunks are capped for cost/latency. Very large repositories and individual long lines can be partially indexed.
- A valid citation is not proof of answer correctness. Groundedness requires independent review.
- Use a dedicated Atlas test database for live evaluation. Keep production deployment on the validated branch.
