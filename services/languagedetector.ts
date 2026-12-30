export type supportedLanguage =
     |"typescript"
     |"tsx"
     |"javascript"
     |"python"
     |"go"
     |"rust"
     |"java";

const languageMap: Record<string, supportedLanguage> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    py: "python",
    go: "go",
    rs: "rust",
    java: "java",
};

export function detectLanguage(path:string):supportedLanguage | null{
    const extension = path.split(".").pop()?.toLowerCase();

    return languageMap[extension ?? ""] ?? null;
}