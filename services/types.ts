export type githubTreestrre={
  tree : githubTreestr[]
}

export type githubTreestr = {
  path : string,
  mode : string,
  type : "blob" | "tree",
  sha : string,
  size? : number,
}
export const IGNORED=/(^|\/)(node_modules|dist|build|vendor|\.git|\.next|generated)\/|(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$|\.min\.(js|css)$/

export  type data={
  name : string,
  full_name : string,
  description:string,
  default_branch:string,
  language:string
}

export type GitHubFileResponse = {
  name: string;
  path: string;
  sha: string;
  size: number;
  content: string;
  encoding: string;
};

export type respo = {
  embedding : number[]
}

export type OllamaEmbedResponse = {
  embeddings : number[][]
}

export type CodeChunk = {
  content : string,
  position : number,
  startLine : number,
  endLine : number,
}

export type ToolCall = {
  id : string,
  type : "function",
  function : { name : string, arguments : string },
}

export type ChatMessage = {
  role : "system" | "user" | "assistant" | "tool",
  content : string | null,
  tool_calls? : ToolCall[],
  tool_call_id? : string,
}

export interface NvidiaChatResponse {
choices: Array<{
  message: {
    role: string;
    content: string | null;
    reasoning_content?: string; // Present on reasoning models like DeepSeek R1
    tool_calls?: ToolCall[];
  };
  finish_reason: string;
}>;
}

export const Supportdata=["ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "java",
  "cpp",
  "c",
  "h",
  "hpp",
  "go",
  "rs",
  "rb",
  "php",
  "json",
  "yaml",
  "yml",
  "md",
  "txt",
  "css",
  "html",
  "sql"
  ]