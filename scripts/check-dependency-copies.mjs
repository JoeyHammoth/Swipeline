/**
 * Fails when workspace projects resolve more than one copy of a dependency that
 * has to be a single instance.
 *
 * Svelte keeps module-level state: its DOM operations are initialised once, by a
 * side-effect module the compiler puts in every component. Two copies in one page
 * mean the render functions and the initialisation come from different halves,
 * and the symptom is `invalid_bundler_config`, which looks like a library bug. That
 * is how it reached CI once already (see #94), and a mixed lockfile is the way in.
 * React fails the same way from the other direction: a second copy makes every
 * hook call invalid in whichever tree did not render the component. Vite is
 * checked for the same reason: a plugin built against one major and a bundler
 * from another is a silent misconfiguration rather than an error.
 *
 * Only each project's own dependencies are compared, which is why VitePress keeps
 * its own Vite without failing this: VitePress is not a workspace project, so its
 * transitive Vite never appears here. See ADR-0017 for that split.
 *
 * Usage: pnpm deps:copies
 */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** Dependencies whose copies must not be split across the workspace. */
export const SINGLE_INSTANCE = ['svelte', 'vite', 'react', 'react-dom']

const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies']

/**
 * Every direct dependency version of `names` across the projects in `tree`,
 * which is `pnpm -r ls --json --depth 0` output.
 *
 * Returns each name that resolves to more than one version, with the projects
 * behind each version, plus how many project/name pairs were looked at.
 */
export function copies(tree, names = SINGLE_INSTANCE) {
  const byName = new Map(names.map((name) => [name, new Map()]))
  let checked = 0

  for (const project of tree) {
    for (const field of FIELDS) {
      for (const name of names) {
        const entry = project[field]?.[name]
        if (!entry?.version) continue
        checked += 1
        const versions = byName.get(name)
        if (!versions.has(entry.version)) versions.set(entry.version, new Set())
        versions.get(entry.version).add(project.name)
      }
    }
  }

  const duplicates = []
  for (const [name, versions] of byName) {
    if (versions.size < 2) continue
    duplicates.push({
      name,
      versions: [...versions]
        .map(([version, projects]) => ({ version, projects: [...projects].sort() }))
        .sort((a, b) => a.version.localeCompare(b.version)),
    })
  }

  return { duplicates, checked }
}

/** What pnpm says about the workspace, as JSON. */
export function workspaceTree() {
  const raw = execFileSync('pnpm', ['-r', 'ls', ...SINGLE_INSTANCE, '--json', '--depth', '0'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return JSON.parse(raw)
}

function main() {
  const { duplicates, checked } = copies(workspaceTree())

  if (duplicates.length > 0) {
    console.error('The workspace resolves more than one copy of a single-instance dependency:\n')
    for (const { name, versions } of duplicates) {
      console.error(`  ✗ ${name}`)
      for (const { version, projects } of versions) {
        console.error(`      ${version} — ${projects.join(', ')}`)
      }
    }
    console.error('\nAlign the manifests so one version satisfies every project. Two copies of')
    console.error('svelte break the binding tests with invalid_bundler_config, and two copies')
    console.error('of react break hooks with an invalid hook call; see #94 and ADR-0017.')
    process.exit(1)
  }

  console.log(
    `One copy of each single-instance dependency across ${checked} project dependencies: ${SINGLE_INSTANCE.join(', ')}.`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
