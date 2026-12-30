import fs from "node:fs/promises"
import path from "node:path"
import { githubParser, githubMetadata, githubTree, githubArchive } from "./github"
import { detectLanguage } from "./languagedetector"
import { extractAST, splitText } from "./astExtractor"
import { IGNORED } from "./types"
const MAX_FILE_SIZE = 500_000
//const IGNORED = /(^|\/)(node_modules|dist|build|vendor|\.git|\.next|generated)\/|(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$|\.min\.(js|css)$/

function shouldIndex(file:{ path:string, size?:number }){
    return !IGNORED.test(file.path) && (file.size ?? 0) <= MAX_FILE_SIZE
}

function chunkFile(filePath:string, content:string){
    const language = detectLanguage(filePath)

    if (language) {
        try {
            return { language, parserType : "tree-sitter", chunks : extractAST(content, language) }
        } catch (error) {
            console.error(`AST failed for ${filePath}`, error)
        }
    }

    return { language, parserType : "text-splitter", chunks : splitText(content) }
}

export async function processRepo(repository:string){
    const { owner, repo } = githubParser(repository)
    const metadata = await githubMetadata(owner,repo)
    const tree = await githubTree(owner,repo,metadata.defaultBranch)
    const archive = await githubArchive(owner,repo,metadata.defaultBranch)
    const files = []

    try {
        for (const file of tree.filter(shouldIndex)) {
            try {
                const content = await fs.readFile(path.join(archive.root, file.path), "utf-8")

                // binary files cannot be saved in a postgres text column
                if (content.includes("\0")) continue

                files.push({ path : file.path, content, size : file.size, ...chunkFile(file.path, content) })
            } catch (error) {
                console.error(`failed to read ${file.path}`, error)
            }
        }
    } finally {
        await archive.cleanup()
    }

    const first = files[0]

    if (!first) {
        throw new Error('no supported files found')
    }

    return{
        path : first.path,
        content : first.content,
        size : first.size,
        files,
        owner,
        repo,
        metadata,
        tree,
        repository
    }
}