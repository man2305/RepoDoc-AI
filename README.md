# RepoDoc-AI — Repository Intelligence & Documentation

RepoDoc-AI analyzes a GitHub repository or uploaded ZIP, generates project documentation, and provides AI-assisted README editing. The optional RAG extension lets users ask questions about indexed source code with file and line references.

## Features

- Repository tech-stack, API, model, and configuration analysis.
- AI-generated README with preview, editing and GitHub pull-request export.
- **Codebase Q&A** using Gemini embeddings and MongoDB Atlas Vector Search.
- **Hybrid retrieval** combining vector similarity with text search.
- Server-side repository indexing with short-lived workspace access credentials.
- **Documentation impact suggestions** for changes between a public repository's two latest commits.
- WebSocket analysis progress and SSE-streamed AI chat responses; automated Node tests and frontend-build CI.

## Architecture

```mermaid
flowchart TD
  UI[React + Vite] --> API[Express API]
  API --> ANALYSIS[Static repository analysis]
  ANALYSIS --> README[README generation]
  API --> INDEX[Source code chunking]
  INDEX --> EMB[Gemini embeddings]
  EMB --> DB[(MongoDB Atlas Vector Search)]
  UI --> CHAT[Codebase chat]
  CHAT --> API
  API --> SEARCH[Hybrid retrieval]
  SEARCH --> DB
  SEARCH --> LLM[Python service: Groq generation]
  LLM --> UI
```

## Getting started

1. Install Node.js 22+, Python 3.11+, and create a Groq API key for generation. Use a Gemini API key for embeddings if enabling repository Q&A.
2. Copy `backend/.env.example` to `backend/.env` and configure `GROQ_API_KEY`; optionally configure Atlas and `GEMINI_API_KEY` for codebase Q&A.
3. Install dependencies:

   ```bash
   cd backend && npm ci
   cd ../frontend && npm ci
   ```

4. Install Python requirements for the existing Python service:

   ```bash
   cd backend
   python -m venv venv
   # Activate venv for your operating system.
   pip install -r python-service/requirements.txt
   ```

5. Start the backend with `npm run dev`, then frontend with `npm run dev` from its directory.
6. For **codebase Q&A**, configure a compatible MongoDB Atlas cluster with a Vector Search index as described in [Atlas setup](docs/ATLAS_SETUP.md).

**Without Atlas configuration**, README generation and editing are still available with Groq configured. Vector-backed codebase chat requires both Atlas and Gemini embedding credentials.

## Security and limitations

- This is a portfolio-grade demonstration, not a fully multi-tenant SaaS. Source workspace access is guarded by temporary bearer-style credentials, **not** end-user authentication.
- Source chunks sent to the embedding model should not contain private secrets. Review the repository before upload. Do not use this demo with sensitive private code.
- Indexing is capped for cost and latency; large repositories may be partially covered.
- Documentation impact is heuristic: review Git changes and proposed documentation updates rather than applying them automatically.
- LLM answers may be inaccurate even with retrieved references; the application displays retrieved source ranges, not formal proof of every statement.
- API keys and database connection credentials belong in environment variables, never in Git.

## Quality checks

```bash
cd backend && npm test
cd ../frontend && npm run build
```

## Core code locations

- `backend/src/utils/codeChunks.js` — source selection and chunking
- `backend/src/services/codebaseStore.js` — embeddings, Atlas indexing, retrieval
- `backend/src/routes/analyze.js` — ingestion and documentation generation
- `backend/src/routes/chat.js` — codebase Q&A and SSE output
- `backend/src/routes/changeImpact.js` — change-impact suggestions
- `backend/python-service/prompts.py` — grounded-answer prompt
- `frontend/src/App.jsx` — frontend integration

For actual deployment, additionally implement user authentication, tenant-level authorization, stronger queue processing, and validated production configuration.


## Testing and evaluation

Run the existing and added tests:

```bash
cd backend
npm test
cd python-service
python -m unittest discover -s tests -v
```

The 25-question benchmark, methodology, actual offline results and live evaluation
instructions are in [Evaluation report](docs/EVALUATION_REPORT.md).
See [Engineering decisions](docs/ENGINEERING_DECISIONS.md) for security trade-offs
and interview explanations. Live evaluation requires a separate Atlas test database,
Gemini embeddings and a Groq generation key. No real credentials belong in Git.
