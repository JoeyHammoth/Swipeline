/**
 * Builds the archived docs for the newest `v0.*` tag and copies them into the
 * current site at `/v0/`. See ADR-0016.
 *
 * The archive is generated from a tag, never hand-copied: a second VitePress
 * build of the tagged tree with `DOCS_BASE=<base>/v0/` and
 * `DOCS_ARCHIVE_LABEL=<tag>`. Until a `v0.*` tag exists the script prints a
 * notice and exits 0, so the normal site build pays nothing for a feature that
 * has no content yet.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('..', import.meta.url).pathname

/** Numeric segments of a `v0.x.y` tag, or null for anything else. */
export function tagParts(tag) {
  const match = /^v0\.(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(tag)
  if (!match) return null
  return [0, Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

/** The newest `v0.*` tag, by numeric segments rather than string order. */
export function latestV0Tag(tags) {
  let best = null
  let bestParts = null
  for (const tag of tags) {
    const parts = tagParts(tag.trim())
    if (!parts) continue
    if (!bestParts || compareParts(parts, bestParts) > 0) {
      best = tag.trim()
      bestParts = parts
    }
  }
  return best
}

function compareParts(left, right) {
  for (let index = 0; index < left.length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** `/Swipeline/` → `/Swipeline/v0/`; `/` → `/v0/`. */
export function archiveBase(base) {
  const trimmed = base.endsWith('/') ? base.slice(0, -1) : base
  return `${trimmed}/v0/`
}

function run(command, args, cwd, env = {}) {
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  })
}

function gitTags() {
  try {
    return execFileSync('git', ['tag', '--list', 'v0.*'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
  } catch {
    return []
  }
}

function main() {
  const args = process.argv.slice(2)
  const intoIndex = args.indexOf('--into')
  const into = resolve(
    intoIndex === -1 ? join(ROOT, 'docs/.vitepress/dist/v0') : (args[intoIndex + 1] ?? ''),
  )
  const base = process.env.DOCS_BASE ?? '/Swipeline/'
  const tag = latestV0Tag(gitTags())

  if (args.includes('--check') || !tag) {
    console.log(
      tag
        ? `Would archive ${tag} into ${into} (base ${archiveBase(base)})`
        : 'No v0.* tag yet — nothing to archive. The first release tag turns this on.',
    )
    return
  }

  if (!existsSync(join(ROOT, 'docs/.vitepress/dist'))) {
    console.error('Build the current site first: the archive is copied into it.')
    process.exitCode = 1
    return
  }

  const worktree = mkdtempSync(join(tmpdir(), 'swipeline-archive-'))
  console.log(`Archiving ${tag} from a worktree at ${worktree}`)
  try {
    run('git', ['worktree', 'add', '--detach', worktree, tag], ROOT)
    run('pnpm', ['install', '--frozen-lockfile'], worktree)
    run('pnpm', ['build'], worktree)
    run('pnpm', ['schemas:export'], worktree)
    run('pnpm', ['docs:build'], worktree, {
      DOCS_BASE: archiveBase(base),
      DOCS_ARCHIVE_LABEL: tag,
    })
    cpSync(join(worktree, 'docs/.vitepress/dist'), into, { recursive: true })
    console.log(`Archived ${tag} into ${into}`)
  } finally {
    try {
      run('git', ['worktree', 'remove', '--force', worktree], ROOT)
    } catch {
      rmSync(worktree, { recursive: true, force: true })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
