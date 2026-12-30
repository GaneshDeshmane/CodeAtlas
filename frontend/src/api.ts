

export interface MeResponse {
  user: Record<string, unknown>;
}

export interface Source {
  chunkId: number;
  position: number;
  similarity: number;
  preview: string;
}

export interface AgentResponse {
  answer: string;
  sources: Source[];
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseJsonSafe(res: Response): Promise<any | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function getMe(): Promise<MeResponse["user"] | null> {
  const res = await fetch("/me", { credentials: "include" });
  if (res.status === 401) return null;
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new ApiError((data && data.msg) || `Failed to check session (${res.status})`, res.status);
  return (data as MeResponse).user;
}

export const LOGIN_URL = "/login";
export async function logout(): Promise<void> {
  await fetch("/logout", { credentials: "include" });
}

export async function ingestRepository(repository: string): Promise<{ msg: string; repository: string }> {
  const res = await fetch("/ingestion", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ repository }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError((data && data.msg) || `Ingestion failed (${res.status})`, res.status);
  }

  while (true) {
    await new Promise((resolve) => setTimeout(resolve, 5000));

    const statusRes = await fetch(`/ingestion/status?repository=${encodeURIComponent(data.repository)}`, {
      credentials: "include",
    });
    const job = await parseJsonSafe(statusRes);
    if (!statusRes.ok) {
      throw new ApiError((job && job.msg) || `Status check failed (${statusRes.status})`, statusRes.status);
    }
    if (job?.status === "ingested") return data;
    if (job?.status !== "processing") throw new ApiError("Ingestion failed, please try again", 500);
  }
}

export async function askAgent(
  repository: string,
  question: string,
  onSources: (sources: Source[]) => void,
  onToken: (text: string) => void,
): Promise<void> {
  const res = await fetch("/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ repository, question }),
  });
  if (!res.ok || !res.body) {
    const data = await parseJsonSafe(res);
    throw new ApiError((data && data.msg) || `Agent request failed (${res.status})`, res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";

    for (const raw of events) {
      if (!raw.startsWith("data: ")) continue;
      const event = JSON.parse(raw.slice(6));

      if (event.type === "sources") onSources(event.sources);
      if (event.type === "token") onToken(event.text);
      if (event.type === "error") throw new ApiError(event.msg, 500);
      if (event.type === "done") return;
    }
  }
  throw new ApiError("The answer was cut off, please try again", 500);
}

 const AGENT_URL = "/agents/run"

export type AgentResult = {
  success: boolean;
  message?: string;
  diff?: string;
  commit?: { success?: boolean; [key: string]: unknown };
  pullRequest?: string;
};

export async function runAgentTask(repository: string, task: string): Promise<AgentResult> {
  const res = await fetch(AGENT_URL, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repository, task }),
  });

  let data: AgentResult | null = null;
  try {
    data = (await res.json()) as AgentResult;
  } catch {
   
  }

  if (!res.ok && !data) {
    throw new Error(`Agent request failed (${res.status})`);
  }
  return data ?? { success: false, message: "Empty response from agent" };
}
export type Finding = {
  id: string;
  type: "code" | "dependency";
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  file: string;
  line?: number;
  detail: string;
};

export type ScanResult = { findings: Finding[]; warnings: string[] };

export async function scanRepository(repository: string): Promise<ScanResult> {
  const res = await fetch("/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ repository }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError((data && data.msg) || `Scan failed (${res.status})`, res.status);
  }
  return data as ScanResult;
}