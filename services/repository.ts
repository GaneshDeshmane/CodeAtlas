import {githubParser,githubMetadata,githubTree,fileContent,} from "./github"
export async function processRepo(repository:string){
     const data = githubParser(repository)
        const owner=  data.owner
        const repo = data.repo
        const metadata = await githubMetadata(owner,repo)
        const files = await githubTree(owner,repo,metadata.defaultBranch)
        if (files.length === 0) {
            throw new Error('files not found sky')
        }

        // fetch 10 files at a time so GitHub does not rate limit us
        const contentFile: Awaited<ReturnType<typeof fileContent>>[] = []
        for (let i = 0; i < files.length; i += 10) {
            const batch = await Promise.all(
                files.slice(i, i + 10).map(file=>fileContent(
                    owner,repo,metadata.defaultBranch,file.path
                ))
            )
            contentFile.push(...batch)
        }

        if(!contentFile[0]){
            throw new Error('file have no content')
        }
    return{
        path : contentFile[0].path,
        content : contentFile[0].content,
        size : contentFile[0].size,
        files :contentFile,
        owner,
        repo,
        metadata,
        tree : files,
        repository
    }
}