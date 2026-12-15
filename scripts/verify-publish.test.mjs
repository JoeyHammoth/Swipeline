import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { attestationTargets, verifyPublish } from './verify-publish.mjs'

function withFixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'swipeline-verify-publish-'))
  try {
    for (const [dir, manifest] of [
      ['core', { name: '@swipeline/core', version: '0.4.1' }],
      ['cli', { name: 'create-swipeline', version: '0.4.1' }],
      ['hidden', { name: '@swipeline/hidden', version: '0.4.1', private: true }],
    ]) {
      mkdirSync(join(root, 'packages', dir), { recursive: true })
      writeFileSync(
        join(root, 'packages', dir, 'package.json'),
        JSON.stringify({ publishConfig: { access: 'public' }, ...manifest }),
      )
    }
    return run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const resolved = () => ({
  packagesChecked: 2,
  versions: ['0.4.1'],
  problems: [],
})
const missing = () => ({
  packagesChecked: 2,
  versions: ['0.4.1'],
  problems: [
    '@swipeline/core@0.4.1: not on the registry',
    'create-swipeline@0.4.1: not on the registry',
  ],
})
const scopeExists = () => ({ scope: '@swipeline', name: 'swipeline', state: 'exists' })

test('picks one scoped package and the unscoped CLI as the two manifest shapes', () => {
  withFixture((root) => {
    assert.deepEqual(
      attestationTargets(root).map((pkg) => pkg.name),
      ['@swipeline/core', 'create-swipeline'],
    )
  })
})

test('passes when the registry, scope, attestations and clean install all answer', () => {
  withFixture((root) => {
    const asked = []
    const result = verifyPublish(root, {
      published: resolved,
      scope: scopeExists,
      attest: (name, version) => {
        asked.push(`attest:${name}@${version}`)
        return 'present'
      },
      install: (name, version) => {
        asked.push(`install:${name}@${version}`)
        return { ok: true, detail: 'imported (42 exports)' }
      },
    })
    assert.equal(result.ok, true)
    assert.deepEqual(
      result.checks.map((entry) => entry.name),
      [
        'Every manifest version resolves on npm',
        'The @swipeline scope exists on npm',
        'Provenance attestation on @swipeline/core@0.4.1',
        'Provenance attestation on create-swipeline@0.4.1',
        'Installs away from the workspace (@swipeline/core@0.4.1)',
      ],
    )
    assert.deepEqual(asked, [
      'attest:@swipeline/core@0.4.1',
      'attest:create-swipeline@0.4.1',
      'install:@swipeline/core@0.4.1',
    ])
  })
})

test('stops after naming a missing version instead of asking npm twice', () => {
  withFixture((root) => {
    let later = 0
    const result = verifyPublish(root, {
      published: missing,
      scope: scopeExists,
      attest: () => {
        later += 1
        return 'present'
      },
      install: () => {
        later += 1
        return { ok: true, detail: '' }
      },
    })
    assert.equal(result.ok, false)
    assert.equal(later, 0)
    assert.equal(result.checks.length, 2, 'registry and scope only')
    assert.match(
      result.checks[0].detail,
      /2 problems: .*@swipeline\/core@0\.4\.1: not on the registry/,
    )
  })
})

test('reports a missing scope, a missing attestation and a failed install by name', () => {
  withFixture((root) => {
    const result = verifyPublish(root, {
      published: resolved,
      scope: () => ({ scope: '@swipeline', name: 'swipeline', state: 'missing' }),
      attest: (name) => (name === '@swipeline/core' ? 'present' : 'missing'),
      install: () => ({ ok: false, detail: 'npm error code E404' }),
    })
    assert.equal(result.ok, false)
    const failing = result.checks.filter((entry) => !entry.ok)
    assert.deepEqual(
      failing.map((entry) => entry.name),
      [
        'The @swipeline scope exists on npm',
        'Provenance attestation on create-swipeline@0.4.1',
        'Installs away from the workspace (@swipeline/core@0.4.1)',
      ],
    )
    assert.match(failing[0].detail, /404/)
    assert.match(failing[1].detail, /dist\.attestations is empty/)
    assert.match(failing[2].detail, /E404/)
  })
})

test('an npm failure is reported as a failed lookup, not as an unsigned package', () => {
  withFixture((root) => {
    const result = verifyPublish(root, {
      published: resolved,
      scope: () => ({ scope: '@swipeline', name: 'swipeline', state: { error: 'E401' } }),
      attest: () => ({ error: 'E401 Unauthorized' }),
      install: () => ({ ok: true, detail: 'ok' }),
    })
    assert.equal(result.ok, false)
    assert.match(result.checks[1].detail, /could not be checked \(E401\)/)
    assert.match(result.checks[2].detail, /lookup failed \(E401 Unauthorized\)/)
  })
})
