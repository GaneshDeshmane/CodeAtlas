import { Router } from "express";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { searchCode, readFile, editFile } from "./tools";
import { repositoryTool } from "../gitservice/service/repositoryTool";
import { getDiff } from "../gitservice/service/getDiff";
import { gitCommit } from "../gitservice/service/commit";
import { branch } from "../gitservice/service/Branch";
import { gitPush } from "../gitservice/service/push";
import { createPullRequest } from "../gitservice/service/pull";
import { githubMetadata } from "../services/github";
import type { ChatMessage, NvidiaChatResponse, ToolCall } from "../services/types";
import { message } from "./systemPrompt";
import { tools } from "./toolPrompt";
import { prisma } from "../db/db";
import { rateLimit } from "../middleware/rate-limit.middleware";

const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const NVIDIA_MODEL = process.env.NVIDIA_MODEL ?? "nvidia/nemotron-3.5-super-vl-120b-a12b";
const max_count: number = 15;

async function askModel(messages: ChatMessage[]) {
  const response = await fetch(NVIDIA_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.NVIDIA_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: NVIDIA_MODEL,
      messages,
      tools,
      tool_choice: "auto",
      temperature: 0.2,
      max_tokens: 8192,
      stream: false,
    }),
    signal: AbortSignal.timeout(180_000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`NVIDIA request failed (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as NvidiaChatResponse;
  const choice = data.choices[0];

  if (!choice) throw new Error("Empty response from model");
  if (choice.finish_reason === "length") throw new Error("Model response was cut off");

  return choice.message;
}

async function runTool(
  toolCall: ToolCall,
  query: string,
  repositoryId: number,
  workspace: string,
  knownPath: Set<string>,
  changedFiles: Set<string>
) {
  const toolName = toolCall.function.name;

  try {
    // NVIDIA sends arguments as a JSON string
    const args = JSON.parse(toolCall.function.arguments || "{}");

    if (toolName === "searchCode") {
      const result = (await searchCode(args.query ?? query, repositoryId)) as { path: string }[];

      for (const item of result) {
        knownPath.add(item.path);
      }
      return result;
    }

    if (toolName !== "readFile" && toolName !== "editFile") {
      return { error: `Unknown tool: ${toolName}` };
    }

    if (!knownPath.has(args.filePath)) {
      return {
        error: `Invalid file path: ${args.filePath}. The path was not returned by searchCode.`
      };
    }

    if (toolName === "readFile") {
      return await readFile(workspace, args.filePath);
    }

    const result = await editFile(workspace, args.filePath, args.oldCode, args.newCode);

    if (!(result && "error" in result && result.error)) {
      changedFiles.add(args.filePath);
    }
    return result;
  } catch (error) {
    // give the error to the model so it can try again
    return { error: `Tool failed: ${String(error)}` };
  }
}

export async function run(
  query: string,
  repositoryId: number,
  workspace: string,
  repository: string,
  userMessage: string,
  owner: string,
  repositoryName: string
) {
  const messages: ChatMessage[] = [
    { role: "system", content: message },
    { role: "user", content: query }
  ];

  const clonerepo = await repositoryTool(repository, workspace);

  if (!clonerepo.success) {
    return { success: false, message: "Repository not cloned" };
  }

  const branchName = `codeatlas/task-${Date.now()}`;
  const createBranch = await branch(workspace, branchName);

  if (!createBranch.success) {
    return { success: false, message: "Branch creation failed" };
  }

  const knownPath = new Set<string>();
  const changedFiles = new Set<string>();
  let valuemessage = "";
  let finished = false;

  for (let count = 1; count <= max_count; count++) {
    console.log("Count:", count);

    const reply = await askModel(messages);
    const toolCalls = reply.tool_calls;

    if (!toolCalls || toolCalls.length === 0) {
      valuemessage = reply.content || "";
      finished = true;
      break;
    }

    messages.push({
      role: "assistant",
      content: reply.content || "",
      tool_calls: toolCalls
    });

    // every tool call needs its own answer
    for (const toolCall of toolCalls) {
      const result = await runTool(toolCall, query, repositoryId, workspace, knownPath, changedFiles);

      console.log("Tool:", toolCall.function.name);

      messages.push({
        role: "tool",
        content: JSON.stringify(result) ?? "done",
        tool_call_id: toolCall.id
      });
    }
  }

  // never open a PR with half finished work
  if (!finished) {
    return { success: false, message: "Agent hit the step limit before finishing." };
  }

  const GitDiff = await getDiff(workspace);

  if (!GitDiff) {
    return { success: true, message: valuemessage || "No code changes were made." };
  }

  const files = Array.from(changedFiles);

  if (files.length === 0) {
    return { success: false, message: "Changes detected, but no edited files were tracked.", diff: GitDiff };
  }

  const commit = await gitCommit(files, userMessage, workspace);

  if (!commit.success) {
    return { success: false, message: "Commit failed", diff: GitDiff };
  }

  const push = await gitPush("origin", branchName, workspace);

  if (!push.success) {
    return { success: false, message: "Push failed", diff: GitDiff };
  }

  const { defaultBranch } = await githubMetadata(owner, repositoryName);

  const pr = await createPullRequest(
    owner,
    repositoryName,
    branchName,
    defaultBranch,
    `CodeAtlas: ${userMessage.slice(0, 200)}`,
    "Changes generated by the CodeAtlas coding agent."
  );

  if (!pr.success) {
    console.error("PR creation failed:", pr.message);
    return { success: false, message: pr.message, diff: GitDiff, commit };
  }

  return {
    success: true,
    message: valuemessage,
    diff: GitDiff,
    commit,
    pullRequest: pr.url
  };
}

// match by full url, two owners can have a repo with the same name
async function findRepositoryId(urls: string[]): Promise<number | null> {
  const row = await prisma.repository.findFirst({
    where: { url: { in: urls } },
    select: { id: true }
  });
  return row?.id ?? null;
}

export const agentRunRouter = Router();

agentRunRouter.post("/run", rateLimit({
  limit: 5,
  windowSec: 60,
  keyPrefix: "agent-run",
}), async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ success: false, message: "Not signed in" });
  }

  const { repository, task } = req.body ?? {};
  if (typeof repository !== "string" || typeof task !== "string" || !task.trim()) {
    return res.status(400).json({ success: false, message: "repository and task are required" });
  }

  let url: URL;
  try {
    url = new URL(repository.trim());
  } catch {
    return res.status(400).json({ success: false, message: "Invalid repository URL" });
  }

  const [owner, rawName] = url.pathname.split("/").filter(Boolean);
  if (url.hostname !== "github.com" || !owner || !rawName) {
    return res.status(400).json({ success: false, message: "Enter a valid https://github.com/owner/repo URL" });
  }

  const repositoryName = rawName.replace(/\.git$/, "");
  const repositoryUrl = `https://github.com/${owner}/${repositoryName}`;

  req.setTimeout(0);
  res.setTimeout(0);

  let workspace: string | null = null;

  try {
    const repositoryId = await findRepositoryId([
      repository.trim(),
      repositoryUrl,
      `${repositoryUrl}.git`,
      `${repositoryUrl}/`,
    ]);

    if (repositoryId == null) {
      return res.status(409).json({ success: false, message: "Ingest this repository first, then run the agent." });
    }

    workspace = await fs.mkdtemp(path.join(os.tmpdir(), "codeatlas-"));

    const result = await run(
      task.trim(),
      repositoryId,
      workspace,
      repositoryUrl,
      task.trim(),
      owner,
      repositoryName
    );

    return res.json(result);
  } catch (err) {
    console.error("Agent run failed:", err);
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Agent run failed"
    });
  } finally {
    if (workspace) fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
});