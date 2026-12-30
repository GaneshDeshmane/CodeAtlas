import 'dotenv/config'
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { z } from "zod"
import type{ githubTreestrre ,data } from "./types"
import { Supportdata } from './types'

const GITHUB_TOKEN = process.env.GITHUB_TOKEN
const run = promisify(execFile)

async function githubFetch(url:string){
    if (!GITHUB_TOKEN) {
        throw new Error('token not found')
    }
    const respo = await fetch(`https://api.github.com/repos/${url}`,{
        headers:new Headers({
            'Authorization':`Bearer ${GITHUB_TOKEN}`
        })
    })
    if (!respo.ok) {
        throw new Error(`GitHub error ${respo.status} ${respo.statusText} ${await respo.text()}`)
    }
    return respo
}

export function githubParser(repository:string) {
    const link = new URL(repository)
    if(link.host!=="github.com"){
        throw new Error("Github url is invalid")
    }
    const part1=link.pathname.split('/').filter(Boolean)
    const owner = part1[0]
    const repo = part1[1]
    if (!owner || !repo) {
        throw new Error("Invalid GitHub repository URL");
    }
    return {
        owner,
        repo: repo.replace(/\.git$/, ""),
    };
}

export  async function githubMetadata(owner:string,repo:string) {
    const respo = await githubFetch(`${owner}/${repo}`)
    const data = await respo.json() as data
    return({
        name:   data.name,
        fullName: data.full_name,
        description: data.description,
        defaultBranch: data.default_branch,
        language: data.language
    })
}

export async function githubTree(owner:string , repo : string , branch : string) {
    const response = await githubFetch(`${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`)
    const data = await response.json() as githubTreestrre & { truncated?: boolean }

    if (data.truncated) {
        console.warn('repository is very large, GitHub returned only part of the tree')
    }

    return data.tree.filter((item) => {
        const extension = item.path.split(".").pop()?.toLowerCase();

        return (
            item.type === "blob" &&
            item.mode !== "120000" &&
            extension !== undefined &&
            Supportdata.includes(extension)
        );
    });
}

// downloads the whole repository in one request and unpacks it into a temp folder
export async function githubArchive(owner:string,repo:string,branch:string){
    const respo = await githubFetch(`${owner}/${repo}/tarball/${encodeURIComponent(branch)}`)
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), "codeatlas-ingest-"))

    try {
        await fs.writeFile(path.join(folder, "repo.tar.gz"), new Uint8Array(await respo.arrayBuffer()))
        await fs.mkdir(path.join(folder, "repo"))
        // relative paths with cwd, so it also works with tar on Windows
        await run("tar", ["-xzf", "repo.tar.gz", "-C", "repo", "--strip-components=1"], { cwd: folder })
    } catch (error) {
        await fs.rm(folder, { recursive: true, force: true })
        throw error
    }

    return {
        root: path.join(folder, "repo"),
        cleanup: () => fs.rm(folder, { recursive: true, force: true }),
    }
}

export async function fileContent(owner :string,repo:string,branch:string,filePath:string){
    const encodedPath = filePath.split("/").map(encodeURIComponent).join("/")
    const respo = await githubFetch(`${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`)
    const respoType=z.object({
        path: z.string(),
        size: z.number(),
        content: z.string(),
    })
    const respoP=respoType.safeParse(await respo.json())
    if (!respoP.success) {
        throw new Error(`unexpected GitHub response for ${filePath}`)
    }

    return{
        path:  respoP.data.path,
        content: Buffer.from(respoP.data.content, "base64").toString("utf-8"),
        size: respoP.data.size
    }
}