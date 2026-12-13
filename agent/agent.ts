import { Router } from "express";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { searchCode } from "./tools";
import { readFile } from "./tools";
import { repositoryTool } from "../gitservice/service/repositoryTool";
import { editFile } from "./tools";
import { getDiff } from "../gitservice/service/getDiff";
import { gitCommit } from "../gitservice/service/commit";
import { branch } from "../gitservice/service/Branch";
import { gitPush } from "../gitservice/service/push";
import { createPullRequest } from "../gitservice/service/pull";
import { message } from "./systemPrompt";
import { tools } from "./toolPrompt";
import { prisma } from "../db/db";
import { rateLimit } from "../middleware/rate-limit.middleware";
// import { Groq } from "groq-sdk";
import OpenAI from 'openai';


export async function run(
  query: string,
  repositoryId: number,
  workspace: string,
  repository: string,
  userMessage: string,
  owner: string,
  repositoryName: string
) {
  const messages = [
    {
      role: "system" as const,
      content: message
    },
    {
      role: "user" as const,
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

    while (count < max_count) {
      count = count + 1;

      console.log("Count:", count);
      console.log("MESSAGES:", JSON.stringify(messages, null, 2));
  

      const nvidia = new OpenAI({
        apiKey: process.env.NVIDIA_API_KEY,
        baseURL: 'https://integrate.api.nvidia.com/v1',
      });
      
     
        const repo = await nvidia.chat.completions.create({
          model: 'meta/llama-3.3-70b-instruct',
          messages: [{ role: 'user', content: query }],
          temperature: 0.2,
          max_tokens: 256,
          stream: true,
        });
      
        for await (const chunk of repo) {
          process.stdout.write(chunk.choices[0]?.delta?.content || '');
        }
      
      const assistantMessage = repo.choices[0]?.message;

      if (!assistantMessage) {
        throw new Error("Groq returned an empty response");
      }

      const toolCalls = assistantMessage.tool_calls ?? [];

      if (toolCalls.length === 0) {
        valuemessage = assistantMessage.content || "";
        completed = true;
        break;
      }

      messages.push(assistantMessage);

      for (const toolCall of toolCalls) {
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

        let result;

        try {
          if (toolName === "searchCode") {
            result = await searchCode(repository, repositoryId);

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
          content: JSON.stringify(result),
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

    const pr = await createPullRequest(
      owner,
      repositoryName,
      branchName,
      "main",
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

async function findRepositoryId(repositoryName: string): Promise<number | null> {
  const repositoryId = await prisma.repository.findFirst({
    where: {
      name: repositoryName
    },
    select: {
      id: true
    }
  });

  return repositoryId?.id ?? null;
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
    const repositoryId = await findRepositoryId(repositoryName);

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
