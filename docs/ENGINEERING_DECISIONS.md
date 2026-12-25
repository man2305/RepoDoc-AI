# RepoDoc AI — Engineering decisions

## Architecture

React talks to a single Express backend. The backend validates a public GitHub URL,
prepares a temporary shallow clone, extracts repository metadata, optionally
generates documentation using one Groq completion, and indexes source before
cleaning up the checkout. The detector is language-agnostic where supported; it
can still analyze Python projects even though RepoDoc itself no longer uses Python.

For source-code Q&A, Express validates the workspace ID and access key, embeds the
question with Gemini, queries Atlas vector and text indexes in parallel, merges
the ranked candidates with weighted RRF and a bounded exact-symbol boost, removes
near-duplicate chunks, and calls Groq with only the server-selected evidence. The
server checks cited ranges before returning the final answer over SSE.

## Decisions and trade-offs

| Decision | Rationale and limitation |
| --- | --- |
| One Node.js backend | The former Flask service only made REST requests, built prompts and validated output. Node can do all three. No subprocess, local HTTP hop, Python dependency or parallel deploy runtime is needed. A separate Python service would make sense if custom Python ML inference were required later. |
| One documentation request | Generate overview, features and usage in a single JSON completion rather than three separate calls. Validate field shapes; fall back to observed metadata if generation fails. This reduces attempted generation calls per README from three to one, but the combined output still needs live quality validation. |
| Narrow product scope | Accept only public GitHub URLs, eliminating archive extraction and multipart upload handling. Remove conversational README modification, diff workflow, identical template choices and generic improvement suggestions. Retain manual Markdown editing, download and GitHub PR export. |
| Chunking | Cap chunks at 60 lines and 3,600 characters (8-line overlap by default, reduced for small chunks). Include path and symbol names in embedding text. Keep a 120-chunk budget, distribute chunks across files, and avoid lockfiles, secrets and evaluation fixtures. Exceptionally long individual lines can be truncated. |
| Hybrid search | Gemini query embedding retrieves up to 20 vector candidates; keyword search retrieves up to 20. RRF combines ranks without mixing incomparable raw scores. Exact code identifiers receive a small bounded boost and duplicate overlapping ranges are dropped. Parallel retrieval removes a sequential dependency, but live latency/accuracy improvements are not measured yet. |
| Evidence and citations | New chunks fit within the 4,000-character evidence limit; legacy oversized chunks are shortened at line boundaries. Prompt sources are JSON data, not system instructions. Reject incomplete replies and citations outside supplied source ranges. This is not proof every claim is supported. |
| Provider configuration | Use Groq for generation and Gemini for 768-dimensional embeddings; no extra SDK. One bounded completion per request, no automatic retries. An optional OpenAI-compatible local provider can be configured for development, but not for the official Groq benchmark. |
| Workspace access | Store a SHA-256 hash of a random access key, validate it with timing-safe comparison, check workspace status and expiry, and filter both retrieval branches by workspace ID. Drop unexpected foreign rows. Short-lived bearer credentials are not equivalent to account authentication. |
| Secrets and injection | Skip common sensitive files, redact likely credential literals while preserving lines, and never execute model output. Render Markdown without raw HTML or remote image loads. Regex filtering and prompt rules are best-effort, not immunity from all attacks. |
| Testing | Mock provider HTTP responses and MongoDB query behavior. Test error paths, malformed output, GitHub-only input validation, citation checks, workspace isolation and SSE behavior. Use the fixed evidence-labelled benchmark for actual live RAG scoring. Offline ingestion coverage is not retrieval recall. |

## How to explain the trade-off in an interview

> I consolidated Flask into Express because the Python code was only an LLM API
> adapter. The retrieval, indexing and workspace authorization already ran in
> Node. A single backend makes deployment and debugging simpler. I retained
> semantic and lexical retrieval, source-level citation validation and offline
> tests. I have not claimed production retrieval accuracy until the live
> evaluation is measured.

## Not added

No new infrastructure, agent framework, Redis, queue service, Docker workflow,
or custom model training. The existing Atlas configuration remains compatible.
Re-index repositories to use the revised chunk sizing and retrieval metadata.
