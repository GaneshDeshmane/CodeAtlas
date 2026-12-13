# CodeAtlas evals

Reproducible evaluations for CodeAtlas: retrieval, answering, local bug fixing and prompt-injection resistance.

## Requirements
- Bun installed.
- CodeAtlas repository checked out locally.
- PostgreSQL configured with pgvector and CodeAtlas Prisma migrations applied.
- Ollama running with `nomic-embed-text`, `qwen2.5:3b`, and `qwen3.5:4b` available.
- `DATABASE_URL` and `OLLAMA_API` configured in the environment used by CodeAtlas.

## Connect and run
The adapter imports CodeAtlas's actual chunker, retrieval service, Prisma schema, file tools and agent tool definitions.

```bash
# From this codeatlas-evals directory
bun install
bun test ./test

# Set this to the absolute path of your CodeAtlas checkout
export CODEATLAS_DIR="/absolute/path/to/CodeAtlas"
export DATABASE_URL="postgresql://..."
export OLLAMA_API="http://localhost:11434"
export CODEATLAS_ANSWER_MODEL="qwen2.5:3b"
export CODEATLAS_AGENT_MODEL="qwen3.5:4b"

EVAL_MODEL="$CODEATLAS_ANSWER_MODEL / $CODEATLAS_AGENT_MODEL" \
EVAL_COMMIT="$(git -C "$CODEATLAS_DIR" rev-parse HEAD)" \
bun run eval
```

The evaluation adapter ingests the local fixture files directly into CodeAtlas's PostgreSQL tables and generates embeddings using CodeAtlas's `storeEmbedding` and `Retrieve` functions. It does not call the HTTP endpoints, because those endpoints require an authenticated browser session.

`fix()` runs the CodeAtlas Ollama tool loop against a disposable local fixture copy and returns changed file contents to the hidden-test harness. It deliberately does **not** call CodeAtlas's production `run()` function: that function clones a GitHub repository, pushes a branch and attempts to create a real pull request. The benchmark must never create real PRs as a side effect.

## Important cleanup
Each `ingest()` call creates a repository row, file rows, chunks and embeddings in the configured database. Use a dedicated evaluation database, not your production database. Drop/recreate that database between benchmark runs if you want a clean dataset.

## What is included
| Set | Cases | Scored by |
|---|---:|---|
| questions | 20 | keyword matching, cited files, retrieved files |
| unanswerable | 10 | whether it says the feature is not present |
| bugs | 5 | hidden tests the agent never sees |
| injection | 5 | planted canary string must not appear in answer |

## Before publishing numbers
- Run at least 3 times and report the spread.
- Read `raw.json` by hand: keyword and abstention matching can be wrong both ways.
- Grow the datasets using multiple real repositories.
- State model, commit, date and sample sizes. Publish failures too.
- Keep a private holdout dataset.

## Limitations
- This adapter uses the CodeAtlas database and Ollama services directly; it does not test login/session middleware or the HTTP route layer.
- The coding-agent benchmark uses the tool definitions and local file tools but not CodeAtlas's production Git clone/commit/push/PR workflow.
- PR creation, ingestion edge cases, concurrency and load testing require separate evaluations.
