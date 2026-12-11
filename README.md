# CodeAtlas

Ask questions about a GitHub repository, or describe a change in plain English and get a pull request.

CodeAtlas ingests a repo, embeds its code, retrieves the chunks relevant to your question, and has a local LLM answer from them. You can also describe a change in simple language, and CodeAtlas automatically opens a pull request in the repo. I'm building the pipeline myself (no LangChain RAG abstractions, no vector-DB-as-a-service) to understand how embeddings, vector search and LLM orchestration fit together.

> **Status: work in progress.** The pipeline runs end to end, but it isn't ready to be exposed publicly. See [Known limitations](#known-limitations).

## Features

- Pulls a repo's metadata, default branch and file tree from its GitHub URL
- Filters to the files worth indexing and fetches their contents
- Splits files into chunks (1000 characters, 200 overlap)
- Generates 768-dimension embeddings locally with `nomic-embed-text`
- Stores everything in PostgreSQL with pgvector
- Runs similarity search scoped to a single repository
- Answers with `llama3.2:1b`, prompted to use only the retrieved code and cite sources
- Returns the source chunks alongside each answer
- Login through Auth0
- Automatically generates a pull request from a plain-language description of the change
- Rate limits agent runs to 5 per 60 seconds

Embeddings and generation run locally through Ollama, with no external AI API calls.

## How it works

```
GitHub repo URL
  → metadata + file tree
  → file contents
  → chunking
  → embeddings (Ollama)
  → PostgreSQL + pgvector

Question
  → embedding
  → similarity search
  → grounded prompt
  → local LLM
  → answer + cited sources
```

### Pull request agent

```
Task in plain language
  → clone repo and create a branch
  → qwen3.5:4b searches, reads and edits code (up to 10 steps)
  → commit and push
  → pull request
```

![CodeAtlas architecture](https://github.com/user-attachments/assets/85e2d686-15ff-4c2f-940b-32944ea3a9b2)

## Tech stack

| Layer | Tools |
| --- | --- |
| Runtime and API | TypeScript, Bun, Express |
| Data | PostgreSQL, pgvector, Prisma |
| AI | Ollama (`nomic-embed-text`, `llama3.2:1b`, `qwen3.5:4b`), LangChain Text Splitters |
| Integrations | GitHub API, Auth0, Passport |

## Getting started

### Prerequisites

- [Bun](https://bun.sh)
- PostgreSQL with the pgvector extension
- [Ollama](https://ollama.com), running locally
- Git
- A GitHub token with write access to repos where you want pull requests opened
- An Auth0 application

### Setup

1. Pull the models:

   ```bash
   ollama pull nomic-embed-text
   ollama pull llama3.2:1b
   ollama pull qwen3.5:4b
   ```

2. Install dependencies:

   ```bash
   bun install
   ```

3. Create a `.env` file in the project root:

   ```env
   DATABASE_URL=postgresql://...
   OLLAMA_API=http://localhost:11434
   GITHUB_TOKEN=your_github_token
   SESSION_SECRET=a_long_random_string
   AUTH0_DOMAIN=your-tenant.auth0.com
   AUTH0_CLIENT_ID=...
   AUTH0_CLIENT_SECRET=...
   BACKEND_URL=http://localhost:3001
   FRONTEND_URL=http://localhost:5173
   ```

4. Apply the database migrations:

   ```bash
   bunx prisma migrate deploy
   ```

5. Start the server on port 3001:

   ```bash
   bun index.ts
   ```

## Usage

Ingest a repository:

```bash
curl -X POST http://localhost:3001/ingestion \
  -H "Content-Type: application/json" \
  -d '{"repository": "https://github.com/owner/repo"}'
```

Ask a question about it:

```bash
curl -X POST http://localhost:3001/agent \
  -H "Content-Type: application/json" \
  -d '{"repository": "https://github.com/owner/repo", "question": "How does auth work here?"}'
```

Open a pull request from a description of the change. Ingest the repo first, and send the cookie from a signed-in session:

```bash
curl -X POST http://localhost:3001/agent/run \
  -H "Content-Type: application/json" \
  -H "Cookie: <your_session_cookie>" \
  -d '{"repository": "https://github.com/owner/repo", "task": "Fix the typo in the login error message"}'
```

The response includes the diff and the pull request URL. This endpoint allows 5 requests per 60 seconds.

## Known limitations

- Ingesting the same repo twice will likely fail on a unique constraint
- No batching or throttling of GitHub and Ollama calls during ingestion, so large repos are slow and may hit GitHub rate limits
- No automated tests or CI
- Only basic input validation
- Some debug code and scratch files still need cleanup
- Pull requests always target `main`, so repos with a different default branch aren't supported yet
- Review generated pull requests before merging them

## Roadmap

- [ ] Idempotent ingestion
- [ ] Rate limiting and batching for GitHub and Ollama
- [ ] Re-index when a repo updates
- [ ] Automated tests and evals
- [ ] Code-aware chunking

## Why I'm building this

To learn by doing it, not by stitching together someone else's abstractions. Long term, I want CodeAtlas to genuinely understand a codebase and help you work in it.

## License

Licensed under the Apache License 2.0. See [LICENSE](./LICENSE).
