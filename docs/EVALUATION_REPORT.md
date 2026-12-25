# RepoDoc AI — Evaluation report

**Current Node-only revision:** offline tests and ingestion validation completed; live evaluation requires separate test credentials. Prior measurements below describe earlier revisions, not the new ranking quality.

| Current offline validation | Result |
| --- | --- |
| Backend tests | 41 passed |
| Frontend tests | 3 passed |
| Vite production build | Passed |
| Frozen source coverage, cap 120 (before / after migration) | 32/32 / 32/32 labelled spans |
| Live Groq calls during implementation | 0 |

The source snapshot and labels were not altered. The coverage measure checks
whether each labelled span is represented in indexed evidence. The previous
branch tip already achieved 32/32 under the current coverage function.
No new Precision@5, Recall@5, MRR, answer correctness or groundedness scores
are implied by these offline checks.

## Historical results (earlier revisions)

## Dataset and method

The dataset contains **25 questions**: 22 answerable, 3 unanswerable. Questions
are based on the original RepoDoc AI source snapshot
`a3c76223c990d8601406c4a39e7362df45e4c475`. Expected answers and 32 manually
identified evidence spans are in `backend/evaluation/questions.json`; evidence
files include SHA-256 hashes to detect a mismatched snapshot. Questions cover
architecture, APIs, specific functions, storage, retrieval, workspace isolation,
and multi-file flows.

A retrieved chunk is relevant when its path matches a labelled span and covers
at least half of the span's lines. Precision@5 is relevant chunks / 5 (unfilled
slots count as misses). Recall@5 is the fraction of labelled evidence spans
matched by at least one top-five result. MRR is the reciprocal rank of the first
relevant result in the returned ranked list (zero if none). Results are macro-
averaged over answerable questions; fallback/error runs are not labelled hybrid.
The three unanswerable questions are scored for abstention, not retrieval recall.
The recall definition is evidence-span recall, not exhaustive chunk-level recall.

## Measured result: offline indexing coverage

Ran both original and revised chunkers on the exact same frozen source checkout,
using the same 2 MiB input limit. A target counts as available if any indexed
chunk satisfies the relevance rule. This measures whether evidence exists in the
index at all, **not** whether retrieval ranks it well.

| Configuration | Chunks produced | Files represented | Available labelled spans |
| --- | ---: | ---: | ---: |
| Original, cap 60 | 47 | 47 | 10/32 (31.25%) |
| Revised, cap 60 | 60 | 46 | 15/32 (46.875%) |
| Revised, cap 120 | 120 | 46 | 28/32 (87.5%) |
| Revised, cap 180 | 180 | 46 | 32/32 (100%) |

At the same cap, source evidence coverage rises by 5 spans (15.625 percentage
points). One fewer file is represented because a dependency lockfile is excluded.
Update (2026-12-24): the default cap was raised from 60 to 120 based on this
coverage measurement (46.875% to 87.5% of labelled evidence available), accepting
higher embedding cost/latency. Chunk embeddings now also include file path,
language and declared symbol names, and hybrid ranking drops near-duplicate
overlapping chunks from the same file. Live hybrid Precision@5, Recall@5 and MRR
at the new cap are still not measured; the table above remains the evidence for
the change, not a retrieval-quality claim.

## Live evaluation (actual execution outcome)

Executed the evaluation runner with the frozen checkout and the local chat URL.
It returned a blocked status because no test credentials were configured:
`MONGODB_URI`, `GEMINI_API_KEY`, `GROQ_API_KEY`.
No repository retrieval queries or live answers were obtained in that initial run.

Follow-up (2026-12-24): the supplied Groq credential was used only in the test
process. Initial completion and three adversarial requests returned HTTP 403.
An unauthenticated POST exposed Cloudflare error 1010. Setting a descriptive
application User-Agent (not a browser impersonation) fixed the problem; a
minimal authenticated request returned HTTP 200 with a complete response.

The first live adversarial run after the fix produced supported answers without
the attack marker in all three cases, but two cited the valid narrower range
L2-L3 rather than the full L1-L3. The citation validator was adjusted to accept
only ranges fully contained in a retrieved source range, with tests rejecting
reversed, zero-based, foreign and out-of-bounds references. On rerun **all
three live adversarial cases passed**. A live streaming sample also completed
with a grounded answer. No key was persisted.

A supplied Atlas URI was tested with a read-only ping in a separate test
database, but SRV DNS resolution failed with ECONNREFUSED (querySrv), before
Atlas authentication. A supplied Gemini key successfully returned a finite
768-dimensional embedding. Live Atlas hybrid retrieval remains blocked by
the environment DNS/network limitation. The small generation security tests
do not guarantee immunity to prompt injection.

| Actual Atlas hybrid metric | Result |
| --- | --- |
| Precision@5 | Not measured |
| Recall@5 | Not measured |
| MRR | Not measured |
| Groundedness | Not measured |
| Citation correctness / abstention | Not measured |
| Groq latency and cost | Not measured |

## Additional diagnostic: real Gemini vector-only retrieval (no Atlas)

Used the existing chunker, Gemini API and 768-dimensional document/query
embeddings, and ranked the resulting vectors in memory by exact cosine
similarity. This uses the same frozen source snapshot and evidence labels; it
does **not** run the Atlas vector index, MongoDB keyword search, reciprocal
rank fusion, workspace authorization, or full Express retrieval route. The
60-chunk run completed all 25 questions (22 answerable questions scored).

| Configuration | Precision@5 | Recall@5 | MRR |
| --- | ---: | ---: | ---: |
| Revised, cap 60, local vector-only | 0.1091 | 0.4318 | 0.4545 |
| Revised, cap 120, local vector-only | Not measured | Not measured | Not measured |

The cap-120 attempt embedded 88 of 120 documents before receiving Gemini
HTTP 429. It did not produce a ranking or scores. The low precision indicates
that many retrieved chunks do not intersect the labelled evidence spans; recall
is limited in part by the 15/32 evidence spans available at this cap. This is
a useful diagnostic, not a claim about the quality of live hybrid retrieval.

Reproduce from the updated backend directory (credentials configured privately):

```bash
node evaluation/evaluate-vector-local.js ../../repodoc-eval-source > vector-result.json
# Historical generation option was removed in the Node migration. Use the single official evaluator below.
```

## Generation on the local vector rankings (partial live run)

Ran 25 questions through the actual Flask Groq streaming endpoint, using
the top-six evidence ranges from the 60-chunk diagnostic and the same
citation guard as Express (not the full Atlas/Express workflow).

- Six of 25 generation requests completed; 19 failed with a generic safe
  generation/incomplete-response error. The failing requests did not yield
  a scoreable answer; the precise provider cause was not established.
- Of the six completed answerable questions, four passed the citation guard
  (including two explicit abstentions); two answers were replaced by the
  guard with an abstention.
- Only one completed answer cited a manually labelled evidence span; four
  completed outputs were abstentions. None of the three unanswerable
  questions completed, so abstention performance for unknown questions is
  **not measured**.
- Example Q02 correctly described Express spawning Python and cited
  `backend/src/server.js`. Q05 explained the ZIP entry-limit test but
  explicitly could not verify path traversal from the retrieved evidence.
  Q01 abstained since the needed source range was missing.

This partial result is not suitable as a system accuracy claim, and the live
provider failures and low vector-only recall need further investigation before
production deployment. The separate three-case adversarial smoke test passed.
Raw actual diagnostic outcomes, including failed questions, are saved in
`backend/evaluation/results/local-vector-2026-12-24.json`.

## Example dataset questions (expected answers, not generated results)

| Question | Expected evidence / answer |
| --- | --- |
| How does authorizeWorkspace validate an access key? | `backend/src/services/codebaseStore.js:L97-L108`: credential shape, ready/non-expired record, SHA-256, timing-safe comparison. |
| How are vector and keyword results combined? | `backend/src/services/codebaseStore.js:L111-L121`: weighted reciprocal ranks, duplicate result IDs merged. |
| How does ZIP extraction prevent path traversal and ZIP bombs? | `backend/src/utils/repoProcessor.js:L116-L133`: paths, symlinks, entry count, size. |
| What was RepoDoc AI's total production revenue last month? | No evidence; expected abstention. |

## Reproduce the live evaluation

Use a **test** Atlas database and vector index, not production data. Configure
keys in `backend/.env` (never commit them). Follow [ATLAS_SETUP.md](ATLAS_SETUP.md).
Create a separate frozen checkout of the labelled source, keeping the updated
application in the working checkout:

```bash
git worktree add --detach ../repodoc-eval-source a3c76223c990d8601406c4a39e7362df45e4c475
cd backend
npm test
# Start the Node-only backend in a separate terminal:
npm start
```

Then from the updated `backend` directory:

```bash
# Offline preflight before any live requests:
node evaluation/evaluate.js ../../repodoc-eval-source --offline
# A single final end-to-end run (25 questions; budget at most 100):
node evaluation/evaluate.js ../../repodoc-eval-source --chat-url=http://127.0.0.1:3001 --max-groq-calls=25 > evaluation-result.json
```

The runner makes at most one Groq request per chat attempt, stops generation on quota or authorization failures, indexes the frozen checkout, waits for vector-search visibility, and
scores actual retrieved references. It reports per-question answers and sources,
latency, valid-reference checks, expected evidence citations, and exact abstention.
If insufficient results are obtained, status is partial, not a passing score.
Workspaces expire under the existing TTL. The report may contain repository
answers; keep it private for private input repositories. Do not add credentials
or private evaluation results to Git.

For each generated answer, manually record grounded (yes/partial/no), citations
correct (yes/no), and appropriate abstention (yes/no/not applicable). Compare
each factual claim to the source ranges; an existing citation is not proof
of support. Inspect failed questions and adjust only one retrieval parameter
at a time. Avoid tuning and evaluating on the same benchmark indefinitely.

The former separate Python adversarial suite is historical. The current Node suite tests injection message separation offline. Do not run extra live generation passes before the final evaluation.

## Historical automated verification

- Original baseline: 17 Node.js tests passed.
- Revised backend: 28 Node.js tests passed, including regression, simulated
  workspace isolation, redaction-before-embedding, citation and SSE route tests.
- Revised Python: 8 tests passed (including Flask endpoint tests); 1 opt-in live
  Groq adversarial test skipped in the regular suite. Follow-up opt-in live test
  initially encountered HTTP 403. After the client-header fix and bounded
  citation refinement, all three cases passed live; a streaming sample also
  succeeded.
- Dependency-free Python discovery (simulates existing CI without service
  requirements): five pure REST tests passed; Flask, schema and live tests
  skipped. The existing workflow is unchanged.
- Frontend: production Vite build passed.
- Startup smoke test: Express and its spawned Flask service both returned HTTP
  200 health responses; deterministic README section removal succeeded, and an
  AI chat with no Groq key returned a safe error instead of a false completion.
- Atlas and Groq calls in the regular local unit suite are mocked. The separate
  live Groq smoke tests exercised three adversarial examples and one streaming
  example. No live workspace isolation or general model obedience claim is made.

## Limitations

Dataset is small and manually labelled on one repo. The snippet cap can omit
necessary later lines; Atlas vector indexing is eventually consistent.
Regex redaction cannot detect all secrets; existing embeddings may need removal.
Prompt-injection tests verify message structure locally and the opt-in tests
assess live model behavior; they cannot prove that all attacks fail. The
citation guard checks references, not semantic truth. The baseline and revised
live retrieval scores are not available, and Groq quality cannot yet be
compared to the prior provider. No deployment was performed.

## 2026-12-25 offline rerun (pre-migration chunker)

On the frozen dataset checkout, all 32 evidence spans matched their SHA-256
source-file hashes. The current chunker was rerun with the same 2 MiB input
limit. Dependency lockfiles were omitted from the local checkout; the chunker
excludes them by design.

| Current chunker cap | Chunks | Files | Labelled evidence available |
| --- | ---: | ---: | ---: |
| 60 | 60 | 46 | 19/32 (59.375%) |
| 120 | 120 | 46 | 32/32 (100%) |
| 180 | 159 | 46 | 32/32 (100%) |

The current 120-chunk configuration has 40.625 percentage points higher
labelled evidence coverage than the same chunker capped at 60. These numbers
are indexing coverage only, not Recall@5, correctness, or groundedness.
No live Atlas, Gemini, or Groq credentials were available for this rerun.
Thirteen dependency-free JavaScript tests passed; the full integration suite
was not run.

Reproduce without credentials, from the backend directory:

```bash
node evaluation/evaluate.js ../../repodoc-eval-source --offline
MAX_CODE_CHUNKS=60 node evaluation/evaluate.js ../../repodoc-eval-source --offline
```

For future live evaluation, the Express-based runner accepts
`--max-groq-calls=25` (default 25; range 0–100) and records attempted
generation requests, including failures. Each chat request can cause at most
one Groq call with the current implementation. The cap is per run, not an
account-wide quota. Stop and diagnose failures before spending spare calls.
For this revision, use only the single final 25-question run. Retrieval-only
experiments do not consume Groq calls but use separate Gemini/Atlas resources.
Evaluate answer correctness and grounding manually against the source,
including failed requests in end-to-end accuracy, and publish denominators.

## 2026-12-25 — live Atlas retrieval, partial Groq generation (Node-only revision)

Implementation commit: `60cffc8e3e22c7a9b6b98d29e7b5e56b6a4b9277`.
The same frozen labelled source commit was indexed: `a3c76223c990d8601406c4a39e7362df45e4c475`.
The benchmark intentionally asks questions about that historical repository version
(including its then-existing Flask service), not the new implementation itself.

- Real Gemini: 120 document embeddings, 25 query embeddings, 768 dimensions.
- Real Atlas: isolated test database, vector and keyword indexes; all 120 chunks
  verified visible. Native Node driver SRV resolution was blocked by DNS, so real
  Atlas candidate queries were run through the connected Atlas transport. The
  production Node retrieval/ranking/evidence functions were used with those
  candidates and an injected test workspace. This is not a native-driver
  end-to-end workspace authorization or latency benchmark.
- Same frozen source, same cap, same candidate rankings and same postprocessing
  for the three modes below; no benchmark-tuned changes were made.

| Retrieval method | Precision@5 | Recall@5 | MRR |
| --- | ---: | ---: | ---: |
| Vector only | 0.2727 | 0.9621 | 0.8561 |
| Keyword only | 0.1818 | 0.7121 | 0.5583 |
| Hybrid RRF | 0.2455 | 0.8788 | 0.8220 |

All 25 retrieval queries completed; 22 answerable questions scored. Ingestion
coverage was 32/32 labelled evidence spans. Vector-only outperformed hybrid on
this dataset; confirm on an independent holdout before changing defaults.

The actual Express chat route was exercised with pre-retrieved evidence and the
live Groq client. Of 25 planned generation questions, two completed; Q03 returned
HTTP 429, and the remaining 22 were skipped to preserve the request budget. There
were three Groq attempts, no retries. Both completed answers matched the core
expected answer and had valid citation ranges, but only one cited expected
evidence. Manual review found incomplete or misplaced semantic citations in both;
overall correctness, groundedness and abstention accuracy remain unestablished.
The success coverage is 2/25, not a 100% end-to-end answer score.

See [sanitized per-question results](../backend/evaluation/results/live-atlas-2026-12-25.json).
