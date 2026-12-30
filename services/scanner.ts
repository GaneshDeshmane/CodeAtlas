import { execFile } from 'child_process'
import { mkdtemp, readdir, readFile, rm, stat } from 'fs/promises'
import { tmpdir } from 'os'
import path from 'path'
import { promisify } from 'util'

const run = promisify(execFile)

export type Finding = {
    id: string
    type: 'code' | 'dependency'
    severity: 'critical' | 'high' | 'medium' | 'low'
    title: string
    file: string
    line?: number
    detail: string
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'vendor', 'coverage'])
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|java|go|rb|php)$|(^|\/)\.env(\.\w+)?$/

const RULES: { title: string; severity: Finding['severity']; pattern: RegExp; detail: string }[] = [
    { title: 'Private key in code', severity: 'critical', pattern: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, detail: 'Remove the key and generate a new one.' },
    { title: 'Possible API key or token', severity: 'critical', pattern: /(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|nvapi-[A-Za-z0-9_-]{30,}|sk-[A-Za-z0-9_-]{32,})/, detail: 'Revoke this key and load it from an environment variable.' },
    { title: 'Hardcoded secret', severity: 'high', pattern: /(password|secret|api_?key|token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i, detail: 'Move the value to an environment variable.' },
    { title: 'Possible SQL injection', severity: 'high', pattern: /(query|execute|\$queryRawUnsafe|\$executeRawUnsafe)\s*\(\s*(`[^`]*\$\{|['"].*['"]\s*\+)/, detail: 'Use parameterized queries.' },
    { title: 'Possible command injection', severity: 'high', pattern: /\b(exec|execSync|system)\s*\(\s*(`[^`]*\$\{|['"].*['"]\s*\+)/, detail: 'Pass arguments as an array, for example with execFile.' },
    { title: 'Unsafe eval', severity: 'high', pattern: /\beval\s*\(|new Function\s*\(/, detail: 'Avoid running strings as code.' },
    { title: 'Possible XSS', severity: 'medium', pattern: /dangerouslySetInnerHTML|\.innerHTML\s*=/, detail: 'Sanitize the value or render it as text.' },
    { title: 'TLS verification disabled', severity: 'high', pattern: /rejectUnauthorized\s*:\s*false|verify\s*=\s*False/, detail: 'Keep certificate verification on.' },
    { title: 'Weak hash', severity: 'medium', pattern: /createHash\(\s*['"](md5|sha1)['"]|hashlib\.(md5|sha1)\(/, detail: 'Use SHA-256, or bcrypt/argon2 for passwords.' },
]

async function walk(dir: string, files: string[] = []) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (files.length >= 3000) break
        const full = path.join(dir, entry.name)
        // symlinks are neither, so they are skipped
        if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) await walk(full, files)
        else if (entry.isFile()) files.push(full)
    }
    return files
}

type Dep = { name: string; version: string; ecosystem: 'npm' | 'PyPI'; file: string }

function readDeps(file: string, content: string): Dep[] {
    const deps: Dep[] = []

    if (path.basename(file) === 'package.json') {
        try {
            const pkg = JSON.parse(content)
            for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
                const version = String(range).match(/^[\^~>=v\s]*(\d+\.\d+\.\d+[\w.-]*)/)?.[1]
                if (version) deps.push({ name, version, ecosystem: 'npm', file })
            }
        } catch { }
    }

    if (path.basename(file) === 'requirements.txt') {
        for (const line of content.split('\n')) {
            const match = line.trim().match(/^([A-Za-z0-9_.-]+)(?:\[.*\])?==([\w.]+)/)
            if (match) deps.push({ name: match[1]!, version: match[2]!, ecosystem: 'PyPI', file })
        }
    }

    return deps
}

async function checkDeps(deps: Dep[]): Promise<Finding[]> {
    if (deps.length === 0) return []

    const res = await fetch('https://api.osv.dev/v1/querybatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
            queries: deps.map(d => ({ package: { name: d.name, ecosystem: d.ecosystem }, version: d.version }))
        })
    })
    if (!res.ok) throw new Error(`OSV error: ${res.status}`)

    const { results } = await res.json() as { results: { vulns?: { id: string }[] }[] }
    const hits = results
        .flatMap((r, i) => (r.vulns ?? []).map(v => ({ id: v.id, dep: deps[i]! })))
        .slice(0, 60)

    return Promise.all(hits.map(async ({ id, dep }) => {
        const detailRes = await fetch(`https://api.osv.dev/v1/vulns/${id}`, { signal: AbortSignal.timeout(15000) })
        const vuln = detailRes.ok ? await detailRes.json() as any : {}
        const level = String(vuln.database_specific?.severity ?? '').toLowerCase()
        const severity = level === 'moderate' ? 'medium'
            : ['critical', 'high', 'low'].includes(level) ? level as Finding['severity']
                : 'medium'

        return {
            id: `${id}-${dep.file}-${dep.name}`,
            type: 'dependency' as const,
            severity,
            title: `${dep.name}@${dep.version}: ${id}`,
            file: dep.file,
            detail: `${vuln.summary ?? 'Known vulnerability'} (https://osv.dev/vulnerability/${id})`
        }
    }))
}

export async function scanRepo(repositoryUrl: string) {
    const dir = await mkdtemp(path.join(tmpdir(), 'scan-'))

    try {
        await run('git', ['clone', '--depth', '1', '--', repositoryUrl, dir], {
            timeout: 60000,
            env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
        })

        const findings: Finding[] = []
        const deps: Dep[] = []
        const warnings: string[] = []

        for (const full of await walk(dir)) {
            const file = path.relative(dir, full)
            const name = path.basename(file)
            const isManifest = name === 'package.json' || name === 'requirements.txt'
            if (!isManifest && !CODE_FILE.test(file)) continue
            if ((await stat(full)).size > 300_000) continue

            const content = await readFile(full, 'utf8')
            deps.push(...readDeps(file, content))

            if (name === '.env' || name === '.env.production') {
                findings.push({ id: `env-${file}`, type: 'code', severity: 'high', title: 'Env file committed', file, detail: 'Remove it from git and rotate any secrets inside.' })
            }

            content.split('\n').forEach((text, i) => {
                if (text.length > 500) return
                for (const rule of RULES) {
                    if (!rule.pattern.test(text)) continue
                    // the matched line is never returned, so secrets don't leak
                    findings.push({ id: `${rule.title}-${file}-${i}`, type: 'code', severity: rule.severity, title: rule.title, file, line: i + 1, detail: rule.detail })
                }
            })
        }

        try {
            findings.push(...await checkDeps(deps.slice(0, 500)))
        } catch (error) {
            console.error(error)
            warnings.push('Dependency check failed, only code was scanned.')
        }

        const order = { critical: 0, high: 1, medium: 2, low: 3 }
        findings.sort((a, b) => order[a.severity] - order[b.severity])
        if (findings.length > 200) warnings.push('Showing the first 200 findings.')

        return { findings: findings.slice(0, 200), warnings }
    } finally {
        await rm(dir, { recursive: true, force: true })
    }
}