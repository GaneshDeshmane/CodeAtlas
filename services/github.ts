import dotenv from 'dotenv'
dotenv.config()
const GITHUB_TOKEN = process.env.GITHUB_TOKEN
import type{githubTreestrre ,data ,GitHubFileResponse} from "./types"
import { Supportdata } from './types'
import{z} from "zod"

export function githubParser(repository:string) {
    const link = new URL(repository)
    if(link.hostname!=="github.com"){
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
    if (!GITHUB_TOKEN) {
        throw new Error('token not found')
    }
    const respo = await fetch(`https://api.github.com/repos/${owner}/${repo}`,{
        headers: new Headers({
            'Authorization':`Bearer ${GITHUB_TOKEN}`,
             Accept: "application/vnd.github+json",
        })
    })
    if (!respo.ok) {
        throw new Error(`error respo ${respo.status} ${respo.statusText}`)
    }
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
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,{
        headers:new Headers({
            'Authorization':`Bearer ${GITHUB_TOKEN!}`,
             Accept: "application/vnd.github+json",
        })

    })
    if (!response.ok) {
        throw new Error(`error respo ${response.status} ${response.statusText}`)
    }

    const data = await response.json() as githubTreestrre & { truncated?: boolean }
    if (data.truncated) {
        console.warn('Repository is too large, GitHub returned only part of the file tree')
    }

    const files = data.tree.filter((item) => {
        const extension = item.path.split(".").pop();

        return (
            item.type === "blob" &&
            item.mode !== "120000" &&
            extension !== undefined &&
            Supportdata.includes(extension)
        );
    });

    return files
}
export async function fileContent(owner :string,repo:string,branch:string,path:string){
    const safePath = path.split('/').map(encodeURIComponent).join('/')
    const respo = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${safePath}?ref=${encodeURIComponent(branch)}`,{
        headers:new Headers({
            'Authorization':`Bearer ${GITHUB_TOKEN!}`,
             Accept: "application/vnd.github+json",
        })
    })
    if (!respo.ok) {
        throw new Error(`error respo ${respo.status} ${respo.statusText} ${await respo.text()}`)
    }
    const data = await respo.json() as GitHubFileResponse
    const respoType=z.object({
        name: z.string(),
        path: z.string(),
        sha: z.string(),
        size: z.number(),
        content: z.string(),
        encoding: z.string(),
    })
    const respoP=respoType.safeParse(data)
    if (!respoP.success) {
        throw new Error(`parsing error for ${path}`)
    }

    // files over 1 MB come back with encoding "none" and empty content
    if (respoP.data.encoding !== 'base64') {
        console.warn(`Skipping large file: ${path}`)
    }

    const html = respoP.data.encoding === 'base64'
        ? Buffer.from(respoP.data.content, 'base64').toString('utf-8')
        : ''
    return{
        path:  respoP.data.path,
        content: html,
        size: respoP.data.size
    }

}