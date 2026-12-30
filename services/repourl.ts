export function normalizeRepoUrl(repository: string): string | null {
    try {
      const url = new URL(repository.trim())
      const [owner, rawName] = url.pathname.split('/').filter(Boolean)
      const name = rawName?.replace(/\.git$/, '')
  
      if (url.protocol !== 'https:' || url.hostname !== 'github.com' || !owner || !name) {
        return null
      }
  
      return `https://github.com/${owner}/${name}`
    } catch {
      return null
    }
  }