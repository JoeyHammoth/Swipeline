/**
 * The docs site's accessibility corrections live in a patch of the vendored
 * VitePress theme (`patches/vitepress@1.6.4.patch`), which no test in this
 * repository reads: a dropped `patchedDependencies` entry, a patch regenerated
 * empty against a release that fixed the markup, or an installed release the
 * entry no longer matches all leave the site building and the browser suite green,
 * because the pages it scans still pass — the corrections are simply gone from
 * markup those pages never showed.
 *
 * This asserts the corrections are in the components that are installed, and that
 * the patch which puts them there is registered for the version installed. A patch
 * that changes nothing is an error: that is what a regeneration against a fixed
 * release leaves behind, and it hides the fact that the corrections now have to
 * come from upstream instead.
 *
 * A missing patch is not an error on its own: once a release carries the fixes,
 * the markers are there without one and dropping the patch is the right move.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const WORKSPACE = 'pnpm-workspace.yaml'
const INSTALLED = 'node_modules/vitepress'
export const COMPONENTS_DIR = 'dist/client/theme-default/components'
const DOC = 'docs/reference/a11y-audit.md'

/**
 * What each corrected component has to contain, and what it must not: the strings
 * are the patch's own edits, so a component that lost them is either unpatched or
 * was never patched.
 */
export const CORRECTIONS = [
  {
    component: 'VPLocalSearchBox.vue',
    includes: [
      ['role="dialog"', 'the dialog root is a dialog'],
      ['aria-modal="true"', 'the dialog is modal'],
      [':aria-label="buttonText"', 'the dialog is named'],
      ['class="visually-hidden"', 'the footer glyphs carry hidden text'],
    ],
    excludes: [
      ['role="listbox"', 'the results are a list, not a listbox'],
      ['role="option"', 'a result is a link, not an option'],
      ['aria-expanded="true"', 'the dialog is not an expanded button'],
    ],
  },
  {
    component: 'VPNavBarSearchButton.vue',
    includes: [[':last-child::after', 'the shortcut keycap is drawn by CSS']],
    excludes: [['>K</kbd>', 'the keycap text is out of the accessible name']],
  },
  {
    component: 'VPSidebarItem.vue',
    includes: [['aria-hidden="true"', 'the caret is hidden from the accessibility tree']],
    excludes: [['aria-label="toggle section"', 'the caret is not a named button']],
  },
]

/** The `patchedDependencies` entry for vitepress, if the workspace declares one. */
/** What one component's source still gets wrong, as sentences. */
export function correctionProblems(correction, source) {
  const problems = []
  for (const [marker, what] of correction.includes) {
    if (!source.includes(marker)) problems.push(`${what} is missing`)
  }
  for (const [marker, what] of correction.excludes) {
    if (source.includes(marker)) problems.push(`${what} is back`)
  }
  return problems
}

export function patchedEntry(workspace) {
  const lines = workspace.split('\n')
  const start = lines.findIndex((line) => line.trim() === 'patchedDependencies:')
  if (start === -1) return null
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== '' && !/^\s/.test(line)) break
    const match = /^\s+vitepress@(\S+):\s*(\S+)\s*$/.exec(line)
    if (match) return { version: match[1], patch: match[2] }
  }
  return null
}

/** Lines a patch adds, ignoring the `+++` file headers. */
export function addedLines(patch) {
  return patch.split('\n').filter((line) => line.startsWith('+') && !line.startsWith('+++')).length
}

export function checkVitepressPatch(root) {
  const problems = []
  const installed = join(root, INSTALLED)

  let version
  const manifest = join(installed, 'package.json')
  if (!existsSync(manifest)) {
    problems.push(`${INSTALLED}: vitepress is not installed`)
  } else {
    version = JSON.parse(readFileSync(manifest, 'utf8')).version
  }

  for (const correction of CORRECTIONS) {
    const path = join(installed, COMPONENTS_DIR, correction.component)
    if (!existsSync(path)) {
      problems.push(`vitepress/${correction.component}: the component is not installed`)
      continue
    }
    for (const problem of correctionProblems(correction, readFileSync(path, 'utf8'))) {
      problems.push(`vitepress/${correction.component}: ${problem}`)
    }
  }

  const workspacePath = join(root, WORKSPACE)
  const entry = existsSync(workspacePath) ? patchedEntry(readFileSync(workspacePath, 'utf8')) : null
  if (!entry) return { problems }

  if (version && entry.version !== version) {
    problems.push(`${WORKSPACE} patches vitepress@${entry.version}; ${version} is installed`)
  }

  const patchPath = join(root, entry.patch)
  if (!existsSync(patchPath)) {
    problems.push(`${WORKSPACE} names ${entry.patch}, which does not exist`)
    return { problems }
  }
  if (addedLines(readFileSync(patchPath, 'utf8')) === 0) {
    problems.push(
      `${entry.patch} changes nothing: the corrections have to come from it or upstream`,
    )
  }

  return { problems }
}

function main() {
  const { problems } = checkVitepressPatch(process.cwd())
  if (problems.length > 0) {
    console.error(`The VitePress corrections are not in effect (see ${DOC}):\n`)
    for (const problem of problems) console.error(`  ✗ ${problem}`)
    process.exit(1)
  }
  console.log(
    'VitePress corrections are in effect: the installed components carry them and the patch matches.',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
