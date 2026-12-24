# RepoDoc AI: Engineering decisions

## Existing architecture

The React frontend submits a GitHub URL or ZIP to Express. The backend validates
the input, clones or extracts a temporary repository, performs deterministic
analysis and optionally asks Flask to generate README sections. It builds a README,
indexes supported source chunks while the checkout exists, and removes the
temporary directory. ZIP extraction already rejects traversal, symlinks and large
archives; GitHub URLs are validated.

For repository questions, Express identifies intent, validates the workspace ID
and secret access key, embeds the question with Gemini, retrieves vector and text
matches from Atlas, merges them using reciprocal rank fusion, and passes source
ranges and the question to the local Flask service. Flask generates the answer.
Express validates cited ranges before sending the verified response over SSE.
The browser renders Markdown, not executable code. README changes are proposed
for review and require Apply; section deletion remains deterministic.

The workspace access key is a bearer capability, not a user account or OAuth
login. A UUID alone is not authorization. The stored hash, timing-safe comparison,
status and expiry checks were already present. This revision strengthens them.

## Changes and interview explanations

| Change and problem | Implementation and why | Alternative and limitation | 30–60 second explanation |
| --- | --- | --- | --- |
| Chunking and retrieval reliability | Fix the NaN default overlap; skip lockfiles, take chunks across files in rounds, score MongoDB text search and report fallback accurately. Reuses the current hybrid search. | Increase chunk limit, AST splitting or rerankers. These increase cost or complexity. Fair round-robin still misses later source lines at low caps. | “I found a default overlap bug that indexed only the first chunk of each file. I fixed it and distributed the chunk budget across files, instead of allowing a long file to consume it. Atlas still retrieves semantic and lexical results; reciprocal rank fusion combines them. I measured source evidence coverage on a fixed benchmark before and after.” |
| Secret handling | Lightweight regex redaction before embedding, before LLM context, and when formatting stored evidence; shared sensitive-path filter. Preserve line numbers; skip clone symlinks. | A dedicated secret scanner detects more provider formats and entropy. Regex has false negatives and false positives, and is not a substitute for revoking exposed credentials. Already-indexed workspaces cannot be retroactively sanitized; expire or delete them before trusting embeddings. | “A secret can exist in normal source code, not just .env. I filter known sensitive files and mask common literal keys, tokens, passwords and private keys before external API calls. The rules are simple to test, and keeping newlines means citations remain meaningful. It is best-effort, not full DLP.” |
| Workspace isolation | Reuse existing key hash and expiry checks. Scope both Atlas queries to the authorized workspace, drop unexpected foreign rows, reject partial credentials and fail closed. | Full user-account auth and per-tenant databases are not needed here. Anyone who holds a valid bearer key can use that workspace until expiry; a compromised key must be invalidated. Database integration still requires an actual Atlas test. | “Each workspace receives a random ID and a separate random access key; the database stores its hash. I verify the key and expiry first, then use that workspace ID in both vector and keyword queries. I even discard any row with another workspace ID. My unit tests prove unauthorized requests do not reach retrieval.” |
| Prompt injection and output | Trusted system messages are separate from JSON question/evidence; indexed chat uses server-held evidence, not browser supplied source or README. Require cited line ranges to stay within retrieved evidence, abstain on invalid references, validate structured feature/improvement output, reject incomplete streams. Render Markdown without raw HTML or automatic remote image loads. | A larger policy engine, strict JSON answers or a separate verifier can reduce other risks. Prompt boundaries do not guarantee obedience; valid citations do not prove each claim. Paths containing spaces can cause conservative citation rejection. Buffering indexed answers sacrifices token-by-token rendering. Without a workspace, chat now uses README evidence only. | “I assume source files can contain attacker-controlled instructions. The system prompt defines rules and retrieved code stays in a JSON evidence field. I check the answer’s cited file ranges against what was actually retrieved and refuse fabricated ranges. I avoid executing generated text. Prompt injection is reduced, not eliminated, and live adversarial checks provide limited empirical evidence.” |
| Groq generation | Replace generation-only Gemini/OpenRouter adapters with one OpenAI-compatible Groq REST client, with streaming plus completion checks. Keep Gemini embedding dimensions, Atlas, Express and Flask unchanged. Remove unused Python LLM packages. | Keep the previous provider, or choose another available Groq model. Rate limits and model availability vary; reasoning tokens count toward generation limits. Latency and quality are not yet benchmarked. A Groq key is now required for AI generation. | “Embeddings and generation solve different tasks. I kept the existing 768-dimensional Gemini embeddings and Atlas index, but used one Groq generation client to simplify the code. It supports the same chat messages and streaming. I can change the model through environment configuration without rebuilding the vector index.” |
| Evaluation | 25 manually labelled repository questions; 22 have evidence spans and 3 are unanswerable. Measure Precision@5, evidence-span Recall@5 and MRR. Review citations, evidence support and abstention separately. | Automated LLM judging or RAG frameworks are larger and may introduce judge bias. This small dataset has limited generalizability and answer groundedness requires manual review. Live scores are unavailable without credentials. | “I define relevance from actual source ranges, not whether an answer sounds good. Precision tells me how clean the top five results are, recall tells me how much expected evidence I found, and MRR tells me how early I found a relevant result. I separately check citations, groundedness and abstention. I distinguish offline indexing coverage from real retrieval scores.” |

## Provider choice (generation only)

Groq's OpenAI-compatible chat completions endpoint supports streaming and
structured formats on supported models. This project does not depend on strict
provider JSON mode; existing Pydantic validation checks structured responses
and falls back to deterministic README features if invalid. The default model is
`openai/gpt-oss-120b`, configurable through `GROQ_CHAT_MODEL`. This choice is
a candidate, not proof that Groq is faster, cheaper or more accurate than Gemini
or OpenRouter for RepoDoc workloads. Compare actual latency, costs and quality on
the same questions before deployment. Verify current model access, prices and
limits in the official documentation:
- https://console.groq.com/docs/models
- https://console.groq.com/docs/openai
- https://console.groq.com/docs/structured-outputs
- https://console.groq.com/docs/rate-limits

## Not added

No Redis, extra database, Kubernetes, new service, container/CI changes, agent
framework, orchestration library, reranker, custom authentication system,
analytics dashboard or automated deployment. The Render change only supplies
the new generation-provider environment configuration; do not deploy until live
checks pass.
