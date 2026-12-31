import React, { useEffect, useState } from "react";
import "./DashboardNEW.css";
import "./Dashboard.css";
import { askAgent, type Source } from "./api";
import { listChats, createChat, ingestInChat, type Chat } from "./chatApi";
import { runAgentTask, type AgentResult } from "./api"
import ScanPanel from "./ScanPanel";
type IngestState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "ok"; repository: string; cached: boolean }
  | { kind: "err"; message: string };

type ChatMessage =
  | { role: "user"; id: string; text: string }
  | { role: "assistant"; id: string; answer: string; sources: Source[] }
  | { role: "assistant-error"; id: string; message: string };

type AgentState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; result: AgentResult }
  | { kind: "err"; message: string };

type Mode = "ask" | "agent" | "scan";

function chatTitle(chat: Chat) {
  return chat.repository ? chat.repository.replace("https://github.com/", "") : "New chat";
}

function uid() {
  return Math.random().toString(36).slice(2);
}

function LogoMark() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <g transform="rotate(-30 12 12)">
        <circle cx="7.3" cy="3.2" r="1.45" />
        <rect x="5.5" y="4.7" width="3.6" height="14.6" rx="1.8" />
        <rect x="14.9" y="4.7" width="3.6" height="14.6" rx="1.8" />
        <circle cx="16.7" cy="20.8" r="1.45" />
      </g>
    </svg>
  );
}

function DiffView({ diff }: { diff: string }) {
  const lines = diff.split("\n");
  return (
    <pre>
      {lines.map((line, i) => {
        let cls = "diff-line";
        if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index "))
          cls += " diff-meta";
        else if (line.startsWith("@@")) cls += " diff-hunk";
        else if (line.startsWith("+")) cls += " diff-add";
        else if (line.startsWith("-")) cls += " diff-del";
        return (
          <div key={i} className={cls}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export default function Dashboard({
  userLabel,
  onSignOut,
  onBackToSite,
}: {
  userLabel?: string;
  onSignOut: () => void;
  onBackToSite: () => void;
}) {
  const [mode, setMode] = useState<Mode>("ask");
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState("");
  const [repository, setRepository] = useState("");
  const [ingestState, setIngestState] = useState<IngestState>({ kind: "idle" });
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  // messages are kept per chat, so switching does not mix them
  const [messagesByChat, setMessagesByChat] = useState<Record<string, ChatMessage[]>>({});

  const [task, setTask] = useState("");
  const [agentState, setAgentState] = useState<AgentState>({ kind: "idle" });

  const chat = chats.find((c) => c.id === chatId);
  const lockedRepo = chat?.repository ?? "";
  const messages = messagesByChat[chatId] ?? [];

  const setMessages = (change: (m: ChatMessage[]) => ChatMessage[]) =>
    setMessagesByChat((all) => ({ ...all, [chatId]: change(all[chatId] ?? []) }));

  function openChat(next: Chat) {
    setChatId(next.id);
    setRepository(next.repository);
    setIngestState({ kind: "idle" });
    setQuestion("");
    setTask("");
    setAgentState({ kind: "idle" });
  }

  async function loadChats() {
    let list = await listChats();
    if (list.length === 0) list = [await createChat()];
    setChats(list);
    openChat(list[0]!);
  }

  useEffect(() => {
    loadChats().catch((err) =>
      setIngestState({ kind: "err", message: err instanceof Error ? err.message : "Could not load chats" }),
    );
  }, []);

  async function handleNewChat() {
    try {
      const next = await createChat();
      setChats((list) => [next, ...list.filter((c) => c.id !== next.id)]);
      openChat(next);
    } catch (err) {
      setIngestState({ kind: "err", message: err instanceof Error ? err.message : "Could not create a chat" });
    }
  }

  async function handleIngest(e: React.FormEvent) {
    e.preventDefault();
    const repo = repository.trim();
    if (!repo || !chatId) return;
    setIngestState({ kind: "pending" });
    try {
      const res = await ingestInChat(chatId, repo);
      setChats((list) => list.map((c) => (c.id === chatId ? { ...c, repository: res.repository } : c)));
      setRepository(res.repository);
      setIngestState({ kind: "ok", repository: res.repository, cached: res.cached });
    } catch (err) {
      // the server unlocks a chat when its first ingestion fails, so reload the list
      const list = await listChats().catch(() => null);
      if (list) setChats(list);
      setIngestState({ kind: "err", message: err instanceof Error ? err.message : "Ingestion failed" });
    }
  }

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    const repo = lockedRepo;
    const q = question.trim();
    if (!repo || !q || asking) return;

    const id = uid();
    setMessages((m) => [
      ...m,
      { role: "user", id: uid(), text: q },
      { role: "assistant", id, answer: "", sources: [] },
    ]);
    setQuestion("");
    setAsking(true);

    const update = (change: (msg: { answer: string; sources: Source[] }) => Partial<{ answer: string; sources: Source[] }>) =>
      setMessages((m) => m.map((msg) => (msg.id === id && msg.role === "assistant" ? { ...msg, ...change(msg) } : msg)));

    try {
      await askAgent(
        repo,
        q,
        (sources) => update(() => ({ sources })),
        (text) => update((msg) => ({ answer: msg.answer + text })),
      );
    } catch (err) {
      setMessages((m) => [
        ...m.filter((msg) => !(msg.id === id && msg.role === "assistant" && !msg.answer)),
        {
          role: "assistant-error",
          id: uid(),
          message: err instanceof Error ? err.message : "Something went wrong asking that.",
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  async function handleRunTask(e: React.FormEvent) {
    e.preventDefault();
    const repo = lockedRepo;
    const t = task.trim();
    if (!repo || !t || agentState.kind === "running") return;

    setAgentState({ kind: "running" });
    try {
      const result = await runAgentTask(repo, t);
      setAgentState({ kind: "done", result });
    } catch (err) {
      setAgentState({ kind: "err", message: err instanceof Error ? err.message : "The agent failed to run." });
    }
  }

  const agentRunning = agentState.kind === "running";
  const busy = asking || agentRunning || ingestState.kind === "pending";
  const ready = Boolean(lockedRepo) && ingestState.kind !== "pending";
  const canCreateChat = !busy && chats.length > 0 && chats.every((c) => c.repository);

  return (
    <div className="dash">
      <header className="dash-header">
        <button className="dash-brand" onClick={onBackToSite} type="button">
          <LogoMark />
          <span>
            CodeAtlas<span className="suffix">.ai</span>
          </span>
        </button>
        <div className="dash-user">
          {userLabel && <span>{userLabel}</span>}
          <button className="dash-link-btn" onClick={onBackToSite} type="button">
            Back to site
          </button>
          <button className="dash-link-btn" onClick={onSignOut} type="button">
            Sign out
          </button>
        </div>
      </header>

      <div className="dash-body">
        <aside className="dash-sidebar">
          <button
            className="dash-btn"
            type="button"
            onClick={handleNewChat}
            disabled={!canCreateChat}
            title={canCreateChat ? "" : "Ingest a repository in your current new chat first"}
          >
            + New chat
          </button>

          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 220, overflowY: "auto" }}>
            {chats.map((c) => (
              <button
                key={c.id}
                className="dash-link-btn"
                type="button"
                onClick={() => openChat(c)}
                disabled={busy}
                aria-current={c.id === chatId}
                style={{ textAlign: "left", opacity: c.id === chatId ? 1 : 0.6, flexShrink: 0 }}
              >
                {chatTitle(c)}
              </button>
            ))}
          </div>

          <form onSubmit={handleIngest} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label className="dash-field-label" htmlFor="repo-input">
              GitHub repository {lockedRepo && "(locked)"}
            </label>
            <input
              id="repo-input"
              className="dash-input"
              type="url"
              placeholder="https://github.com/owner/repo"
              value={repository}
              onChange={(e) => setRepository(e.target.value)}
              readOnly={Boolean(lockedRepo) || ingestState.kind === "pending"}
              required
            />
            <button className="dash-btn" type="submit" disabled={!chatId || busy || !repository.trim()}>
              {ingestState.kind === "pending" ? "Ingesting…" : lockedRepo ? "Sync latest commits" : "Ingest repository"}
            </button>

            {ingestState.kind === "ok" && (
              <div className="dash-status ok">
                {ingestState.cached ? "Already up to date." : "Ingested."} You can ask questions now.
              </div>
            )}
            {ingestState.kind === "err" && <div className="dash-status err">{ingestState.message}</div>}
            {ingestState.kind === "pending" && (
              <div className="dash-status pending">Cloning and embedding the repository — this can take a bit for larger codebases.</div>
            )}
          </form>

          <p className="dash-hint">
            Each chat works with one repository. After ingesting it, start a new chat for another one.
          </p>
        </aside>

        <main className="dash-main">
          <div className="dash-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "ask"}
              className={`dash-tab${mode === "ask" ? " active" : ""}`}
              onClick={() => setMode("ask")}
            >
              Ask
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "agent"}
              className={`dash-tab${mode === "agent" ? " active" : ""}`}
              onClick={() => setMode("agent")}
            >
              Agent
            </button>
            <button
  type="button"
  role="tab"
  aria-selected={mode === "scan"}
  className={`dash-tab${mode === "scan" ? " active" : ""}`}
  onClick={() => setMode("scan")}
>
  Scan
</button>
          </div>

          {mode === "ask" ? (
            <>
              <div className="dash-messages">
                {messages.length === 0 && (
                  <p className="dash-empty">
                    Enter a repository on the left, ingest it, then ask a question about the codebase — answers cite the
                    exact source chunks they're drawn from.
                  </p>
                )}
                {messages.map((m) => {
                  if (m.role === "user") {
                    return (
                      <div key={m.id} className="msg msg-user">
                        {m.text}
                      </div>
                    );
                  }
                  if (m.role === "assistant-error") {
                    return (
                      <div key={m.id} className="msg msg-assistant">
                        <div className="msg-error">{m.message}</div>
                      </div>
                    );
                  }
                  return (
                    <div key={m.id} className="msg msg-assistant">
                      <div className="msg-answer">{m.answer || "Thinking…"}</div>
                      {m.sources.length > 0 && (
                        <details className="msg-sources">
                          <summary>
                            {m.sources.length} source{m.sources.length === 1 ? "" : "s"}
                          </summary>
                          {m.sources.map((s) => (
                            <div className="source-item" key={s.chunkId}>
                              <div className="source-meta">
                                <span>chunk #{s.chunkId} · position {s.position}</span>
                                <span>{Math.round(s.similarity * 100)}% match</span>
                              </div>
                              <div className="source-preview">{s.preview}</div>
                            </div>
                          ))}
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>

              <form className="dash-composer" onSubmit={handleAsk}>
                <input
                  className="dash-input"
                  type="text"
                  placeholder={ready ? "Ask something about this repository…" : "Ingest a repository first"}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  disabled={!ready || asking}
                />
                <button className="dash-btn" type="submit" disabled={!ready || !question.trim() || asking}>
                  {asking ? "Asking…" : "Ask"}
                </button>
              </form>
            </>
         ) : mode === "agent" ? (
            <div className="agent-panel">
              <form className="agent-form" onSubmit={handleRunTask}>
                <label className="dash-field-label" htmlFor="task-input">
                  Engineering task
                </label>
                <textarea
                  id="task-input"
                  className="dash-input agent-textarea"
                  placeholder={
                    ready
                      ? "e.g. Add input validation to the signup handler and update the error message"
                      : "Ingest a repository first"
                  }
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                  disabled={!ready || agentRunning}
                />
                <div className="agent-actions">
                  <button
                    className="dash-btn"
                    type="submit"
                    disabled={!ready || !task.trim() || agentRunning}
                  >
                    {agentRunning ? "Working…" : "Run agent"}
                  </button>
                  <span className="agent-note">
                    The agent edits a new branch, commits, pushes, and opens a Pull Request against main.
                  </span>
                </div>
              </form>

              {agentState.kind === "running" && (
                <div className="dash-status pending">
                  Cloning the repository, searching code and making edits — this can take a few minutes.
                </div>
              )}

              {agentState.kind === "err" && <div className="dash-status err">{agentState.message}</div>}

              {agentState.kind === "done" && (
                <div className="agent-result">
                  <div className={`dash-status ${agentState.result.success ? "ok" : "err"}`}>
                    {agentState.result.message ||
                      (agentState.result.success ? "Done." : "Done")}
                  </div>

                  {agentState.result.pullRequest && (
                    <a className="agent-pr" href={agentState.result.pullRequest} target="_blank" rel="noreferrer">
                      Open Pull Request ↗
                    </a>
                  )}

                  {agentState.result.diff && (
                    <details className="agent-diff" open>
                      <summary>Changes</summary>
                      <DiffView diff={agentState.result.diff} />
                    </details>
                  )}
                </div>
              )}

              {agentState.kind === "idle" && (
                <p className="dash-empty" style={{ margin: 0, textAlign: "left" }}>
                  Describe a change in plain language. You'll see the diff and a link to the Pull Request when it's done.
                </p>
              )}
            </div>
          ) : null}

          <div style={{ display: mode === "scan" ? "contents" : "none" }}>
            <ScanPanel key={chatId} repository={lockedRepo} />
          </div>
        </main>
      </div>
    </div>
  );
}