import React, { useState } from "react";
import { scanRepository, type Finding, type ScanResult } from "./api";

type ScanState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; repository: string; result: ScanResult }
  | { kind: "err"; message: string };

function issueUrl(repository: string, f: Finding) {
  const base = repository.replace(/\/+$/, "").replace(/\.git$/, "");
  const title = `[${f.severity}] ${f.title} in ${f.file}`;
  const body = `**Severity:** ${f.severity}\n**File:** ${f.file}${f.line ? `:${f.line}` : ""}\n\n${f.detail}\n\n_Found by CodeAtlas scan. Please verify before fixing._`;
  return `${base}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

export default function ScanPanel({ repository }: { repository: string }) {
  const [state, setState] = useState<ScanState>({ kind: "idle" });

  async function handleScan() {
    const repo = repository.trim();
    if (!repo) return;
    setState({ kind: "running" });
    try {
      const result = await scanRepository(repo);
      setState({ kind: "done", repository: repo, result });
    } catch (err) {
      setState({ kind: "err", message: err instanceof Error ? err.message : "Scan failed" });
    }
  }

  return (
    <div className="agent-panel">
      <div className="agent-actions">
        <button className="dash-btn" type="button" onClick={handleScan} disabled={!repository.trim() || state.kind === "running"}>
          {state.kind === "running" ? "Scanning…" : "Scan repository"}
        </button>
        <span className="agent-note">Checks code, secrets and dependencies. Results can include false positives.</span>
      </div>

      {state.kind === "err" && <div className="dash-status err">{state.message}</div>}

      {state.kind === "done" && (
        <div className="agent-result">
          <div className="dash-status ok">
            {state.result.findings.length} finding{state.result.findings.length === 1 ? "" : "s"} in {state.repository}
          </div>
          {state.result.warnings.map((w) => (
            <div key={w} className="dash-status pending">{w}</div>
          ))}
          {state.result.findings.map((f) => (
            <div className="source-item" key={f.id}>
              <div className="source-meta">
                <span>{f.severity.toUpperCase()} · {f.type}</span>
                <span>{f.file}{f.line ? `:${f.line}` : ""}</span>
              </div>
              <div>{f.title}</div>
              <div className="source-preview">{f.detail}</div>
              <a className="agent-pr" href={issueUrl(state.repository, f)} target="_blank" rel="noreferrer">
                Open issue ↗
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}