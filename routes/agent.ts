import { Router } from "express";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { searchCode } from "../agent/tools";
import { readFile } from "../agent/tools";
import { repositoryTool } from "../gitservice/service/repositoryTool";
import { editFile } from "../agent/tools";
import { getDiff } from "../gitservice/service/getDiff";
import { gitCommit } from "../gitservice/service/commit";
import { branch } from "../gitservice/service/Branch";
import { gitPush } from "../gitservice/service/push";
import { createPullRequest } from "../gitservice/service/pull";
import { message } from "../agent/systemPrompt";
import { tools } from "../agent/toolPrompt"
import { prisma } from "../db/db";
import { rateLimit } from "../middleware/rate-limit.middleware";
// import { Groq } from "groq-sdk";
import OpenAI from 'openai';

const MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

async function getDefaultBranch(owner: string, repositoryName: string): Promise<string> {
  const response = await fetch(`https://api.github.com/repos/${owner}/${repositoryName}`, {
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
    },
  });

  if (!response.ok) {
    throw new Error(`GitHub error: ${response.status}`);
  }

  const data = await response.json() as { default_branch: string };
  return data.default_branch;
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
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content: message
    },
    {
      role: "user",
      content: query
    }
  ];

  const clonerepo = await repositoryTool(repository, workspace);
  console.log("Clone repository:", clonerepo);

  if (clonerepo.success) {
    const branchName = `codeatlas/task-${Date.now()}`;
    const createBranch = await branch(workspace, branchName);

    if (!createBranch.success) {
      return { success: false, message: "Branch creation failed" };
    }

    let count: number = 0;
    const max_count: number = 10;
    const knownPath = new Set<string>();
    const changedFiles = new Set<string>();
    let valuemessage = "";
    let completed = false;

    const nvidia = new OpenAI({
      apiKey: process.env.NVIDIA_API_KEY,
      baseURL: 'https://integrate.api.nvidia.com/v1',
      maxRetries: 5,
    });

    while (count < max_count) {
      count = count + 1;

      console.log("Count:", count);
      console.log("MESSAGES:", JSON.stringify(messages, null, 2));

      const repo = await nvidia.chat.completions.create({
        model: MODEL,
        messages,
        tools,
        tool_choice: "auto",
        temperature: 0.2,
        max_tokens: 4096,
      });

      const assistantMessage = repo.choices[0]?.message;

      if (!assistantMessage) {
        throw new Error("NVIDIA returned an empty response");
      }

      const toolCalls = assistantMessage.tool_calls ?? [];

      if (toolCalls.length === 0) {
        valuemessage = assistantMessage.content || "";
        completed = true;
        break;
      }

      messages.push(assistantMessage);

      for (const toolCall of toolCalls) {
        if (toolCall.type !== "function") continue;

        const toolName = toolCall.function.name;
        let args;

        try {
          args = JSON.parse(toolCall.function.arguments || "{}");
        } catch {
          messages.push({
            role: "tool",
            content: JSON.stringify({
              error: "Invalid tool arguments"
            }),
            tool_call_id: toolCall.id
          });

          continue;
        }

        let result: any;

        try {
          if (toolName === "searchCode") {
            result = await searchCode(args.query || query, repositoryId);

            for (const item of result) {
              knownPath.add(item.path);
            }
          } else if (toolName === "readFile") {
            if (!knownPath.has(args.filePath)) {
              result = {
                error: `Invalid file path: ${args.filePath}. The path was not returned by searchCode.`
              };
            } else {
              result = await readFile(workspace, args.filePath);
            }
          } else if (toolName === "editFile") {
            if (knownPath.has(args.filePath)) {
              result = await editFile(
                workspace,
                args.filePath,
                args.oldCode,
                args.newCode
              );

              if (!result?.error) {
                changedFiles.add(args.filePath);
              }
            } else {
              result = {
                error: `Invalid file path: ${args.filePath}. The path was not returned by searchCode.`
              };
            }
          } else {
            result = {
              error: `Unknown tool: ${toolName}`
            };
          }
        } catch (err) {
          result = {
            error: err instanceof Error ? err.message : "Tool execution failed"
          };
        }

        console.log("Tool:", toolName);
        console.log("Result:", result);

        messages.push({
          role: "tool",
          content: JSON.stringify(result) ?? "null",
          tool_call_id: toolCall.id
        });
      }
    }

    if (!completed) {
      return {
        success: false,
        message: "Agent reached the maximum number of iterations."
      };
    }

    const GitDiff = await getDiff(workspace);
    console.log(GitDiff);

    if (!GitDiff) {
      return {
        success: true,
        message: valuemessage || "No code changes were made."
      };
    }

    console.log("Code edited");

    const files = Array.from(changedFiles);

    if (files.length === 0) {
      return {
        success: false,
        message: "Changes detected, but no edited files were tracked.",
        diff: GitDiff
      };
    }

    const commit = await gitCommit(files, userMessage, workspace);

    if (!commit.success) {
      return {
        success: false,
        message: "Commit failed",
        diff: GitDiff
      };
    }

    const push = await gitPush("origin", branchName, workspace);

    if (!push.success) {
      return {
        success: false,
        message: "Push failed",
        diff: GitDiff
      };
    }

    const baseBranch = await getDefaultBranch(owner, repositoryName);

    const pr = await createPullRequest(
      owner,
      repositoryName,
      branchName,
      baseBranch,
      `CodeAtlas: ${userMessage}`,
      "Changes generated by the CodeAtlas coding agent."
    );

    if (!pr.success) {
      console.error("PR creation failed:", pr);

      return {
        success: false,
        message: "Pull request creation failed",
        diff: GitDiff,
        commit
      };
    }

    console.log("Pull request:", pr.url);

    return {
      success: true,
      message: valuemessage,
      diff: GitDiff,
      commit,
      pullRequest: pr.url
    };
  } else {
    console.log("Repository not cloned");

    return {
      success: false,
      message: "Repository not cloned"
    };
  }
}

async function findRepositoryId(owner: string, repositoryName: string): Promise<number | null> {
  const repositoryId = await prisma.repository.findFirst({
    where: {
      owner: { equals: owner, mode: "insensitive" },
      name: { equals: repositoryName, mode: "insensitive" }
    },
    orderBy: {
      id: "desc"
    },
    select: {
      id: true
    }
  });

  return repositoryId?.id ?? null;
}

const agentRunRouter = Router();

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
    const repositoryId = await findRepositoryId(owner, repositoryName);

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
export default agentRunRouter;