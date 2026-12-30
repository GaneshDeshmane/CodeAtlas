
import { Octokit } from "octokit";
const GITHUB_TOKEN=process.env.GITHUB_TOKEN
export async function compareBranches(
    owner: string,
    repo: string,
    base: string,
    head: string
) {
    const octokit = new Octokit({ auth: GITHUB_TOKEN });

    const { data } = await octokit.rest.repos.compareCommits({
        owner,
        repo,
        base,
        head
    });

    return data.files ?? [];
}