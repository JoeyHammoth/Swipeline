/**
 * Keeps the quickstart's command blocks runnable.
 *
 * A guide that tells a reader to run a script the repository does not define
 * fails at the first copy-paste, and the error reads as a broken project rather
 * than a stale page. Every `pnpm <script>` maps to a `scripts` entry: the root
 * manifest for a bare command, the filtered package's manifest for
 * `--filter <path> <script>`. Package-manager builtins (`pnpm install`, `exec`,
 * …) are not scripts, so they are skipped.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const QUICKSTART = 'docs/getting-started/quickstart.md'

const PNPM_BUILTINS = new Set([
  'install',
  'add',
  'remove',
  'rm',
  'update',
  'up',
  'run',
  'exec',
  'dlx',
  'create',
  'why',
  'list',
  'ls',
  'outdated',
  'publish',
  'pack',
  'deploy',
  'link',
  'unlink',
  'import',
  'prune',
  'fetch',
  'store',
  'config',
  'setup',
  'env',
  'init',
  'rebuild',
])

/** Every non-empty line in a fenced bash block. */
export function commandLines(markdown) {
  return [...markdown.matchAll(/```bash\n([\s\S]*?)```/g)].flatMap((block) =>
    block[1].split('\n').filter(Boolean),
  )
}

/** Each script-invoking `pnpm` command, with the manifest it runs against. */
export function commands(markdown) {
  const found = []
  for (const line of commandLines(markdown)) {
    const match = line.match(/^pnpm\s+(?:--filter\s+(\S+)\s+)?([\w:-]+)/)
    if (!match || PNPM_BUILTINS.has(match[2])) continue
    found.push({ filter: match[1], script: match[2] })
  }
  return found
}

/** Problems with the commands in `QUICKSTART` under `root`. */
export function quickstartProblems(root = new URL('..', import.meta.url).pathname) {
  const problems = []
  const markdown = readFileSync(join(root, QUICKSTART), 'utf8')
  const scriptsOf = (manifest) => {
    try {
      const parsed = JSON.parse(readFileSync(join(root, manifest), 'utf8'))
      return new Set(Object.keys(parsed.scripts ?? {}))
    } catch {
      return undefined
    }
  }
  for (const { filter, script } of commands(markdown)) {
    const manifest = filter ? join(filter, 'package.json') : 'package.json'
    const invoked = `pnpm ${filter ? `--filter ${filter} ` : ''}${script}`
    const scripts = scriptsOf(manifest)
    if (!scripts) {
      problems.push(`${QUICKSTART}: no manifest at ${manifest} for \`${invoked}\``)
    } else if (!scripts.has(script)) {
      problems.push(`${QUICKSTART}: ${manifest} has no "${script}" script, so \`${invoked}\` fails`)
    }
  }
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = quickstartProblems()
  if (problems.length === 0) {
    console.log('Quickstart commands all name scripts that exist.')
  } else {
    for (const problem of problems) console.error(`- ${problem}`)
    process.exitCode = 1
  }
}
