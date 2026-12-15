# First publish runbook

`docs/releases/0.4.1.md` records the situation: thirty-three packages are versioned,
built and dry-run clean, and none of them exist on npm. OIDC cannot change that
on its own — npm only accepts a trusted publisher for a package that is already
on the registry — so the first publish needs one credential, created by a person,
once.

::: tip Status
Blocked on two things, both of them one person once: the `@swipeline` scope does
not exist on npm (step 2) and the repository has no `NPM_TOKEN` (steps 3–4). The
Release workflow stops at its preflight (`pnpm publish:preflight`), which names the
versions npm does not have and links back here, rather than failing inside the
publish a package at a time.
Everything below the token step is already in place: `pnpm publish:check` proves
all thirty-three manifests are acceptable, the workflow verifies the result afterwards,
and a local-registry rehearsal (below) proves the tarballs install.

The Release workflow also waits on a person before it does anything: its one job
declares `environment: npm-publish`, which has a required reviewer, so a run
starts and then sits at `waiting` with no step run until someone approves it. A
run left there holds the `release` concurrency group, and pushes after it land at
`pending` with no jobs instead of running. That is a prompt, not a fault — approve
the newest run on its page, or cancel the stale one (step 9) — but an unapproved
run is failed by GitHub after 30 days, so a queue is worth clearing rather than
leaving. Approving needs a signed-in maintainer and no token; cancelling needs a
credential with Actions write, and a fine-grained token without it answers
`403 Resource not accessible by personal access token`. A weekly workflow
(`.github/workflows/release-queue.yml`) reports any Release run that has sat in
the queue for 24 hours or more and comments on [#91](https://github.com/JoeyHammoth/Swipeline/issues/91)
when that set appears, changes or clears — it never approves or cancels.
:::

## The order that unblocks it

The steps below are a runbook because each one answers the next. As a list to
tick, in this order — every line ends with the command that proves it done:

- [ ] `npm login` as the account that will hold the release credential;
      `npm whoami` prints the account name. It answers `401 Unauthorized` when
      the stored login has expired, which is what this machine does today.
- [ ] Create the `@swipeline` organisation (step 2); `npm org ls swipeline --json`
      answers with the organisation instead of `404`. Run this after the login:
      signed out, the same check answers `401`, so it cannot tell a missing
      organisation from a missing credential — `pnpm publish:preflight` reports
      the two the same way.
- [ ] Create the granular token (step 3).
- [ ] Store it as `NPM_TOKEN` on the `npm-publish` environment (step 4);
      `gh secret list --env npm-publish --repo JoeyHammoth/Swipeline` lists it.
- [ ] `pnpm publish:preflight` stops naming steps 2 and 4 and lists the versions
      to be published instead.

Nothing else in the release path waits on a person: the manifests pass
`pnpm publish:check`, the local-registry rehearsal below installed the tarballs,
and the Release job verifies every version against the registry afterwards.

## 1. Before the token

- [ ] The [organisation transfer](/operations/org-transfer) is done, or is
      deliberately deferred — the npm scope, the repository owner and the
      trusted-publisher registration must all agree in the end.
- [ ] The npm account that creates the token owns the `@swipeline` scope
      (an npm organisation, not a personal scope) and can publish
      `create-swipeline`.
- [ ] That account has 2FA, and at least one other maintainer can publish.
- [ ] `pnpm publish:check` passes locally: thirty-three packages accepted by
      `npm publish --dry-run`, every advertised entry point in the tarball.

A weekly workflow (`.github/workflows/npm-readiness.yml`) asks the registry for
every manifest version and `npm org ls` for the scope, then comments on
[#91](https://github.com/JoeyHammoth/Swipeline/issues/91) only when one of those
answers changes — so that issue is a current statement rather than a stale one,
and an unchanged week is silent. The first week every manifest version resolves
it also comments once on [#67](https://github.com/JoeyHammoth/Swipeline/issues/67):
that is the deferred adapter template's cue to be built, since a scaffold can now
install `@swipeline/core` from the registry.

## Rehearse against a local registry

Run on 2026-12-06, before any credential existed, to separate "the packages are
wrong" from "the registry will not accept us". It publishes the built workspace
to a throwaway [Verdaccio](https://verdaccio.org/) and installs from it in a clean
directory.

```bash
d=$(mktemp -d)
cat >"$d/config.yaml" <<YAML
storage: $d/storage
uplinks:
  npmjs:
    url: https://registry.npmjs.org/
packages:
  "@swipeline/*":
    access: $all
    publish: $all
  "create-swipeline":
    access: $all
    publish: $all
  "**":
    access: $all
    proxy: npmjs
YAML
npx verdaccio@7 --config "$d/config.yaml" --listen 127.0.0.1:4873 &
pnpm install --frozen-lockfile && pnpm build
pnpm -r publish --no-git-checks --registry http://127.0.0.1:4873 --provenance=false

cd "$(mktemp -d)" && npm init -y >/dev/null
npm install @swipeline/core@0.4.1 @swipeline/server@0.4.1 @swipeline/store-sqlite@0.4.1 \
  --registry http://127.0.0.1:4873
```

`--provenance=false` is required because a local registry signs nothing;
provenance returns with the real one.

**Result:** thirty-one packages published; the clean project installed `core`,
`server`, `cli` and `store-sqlite`; `createUlid`, `createServer` and an in-memory
SQLite store all worked; the `swipeline` binary printed its usage; `LICENSE` and
`NOTICE` were in the tarball; and the published `store-sqlite` still imports
`node:sqlite` rather than a bare specifier.

**What it proves:** the tarballs, the rewritten `workspace:*` dependencies and the
entry points are publishable, and no package needs a file outside its own tarball.

**What it does not prove:** the npm account's ownership of the scope, the token's
permissions, the Release workflow, or provenance. Those stay in the steps below.

## 2. Create the `@swipeline` organisation

npm will not publish a scope nobody owns, and a token cannot create one: the
organisation is made on the website, by a signed-in account. Ask first whether the
name is even available — the preflight does the same check, and `404` is the
answer this project wants today:

```bash
npm org ls swipeline            # 404 = no such organisation yet
```

Then, signed in as the account that will hold the release credential:

1. npmjs.com → avatar → **Organizations** → **Create organization**.
2. Name: `swipeline`. That name is the scope, so packages become
   `@swipeline/core` and `create-swipeline` stays unscoped and owned by the same
   account.
3. Plan: the free tier. It covers public packages, which is every package here; a
   paid plan only buys private ones.
4. Add a second maintainer as an owner, so one lost account does not take the
   release process with it.
5. Confirm the scope exists and the account is in it:

```bash
npm org ls swipeline --json | jq
```

Two things this step cannot fix, both worth settling before anyone clicks create:
if another account already holds the name, the scope is unavailable and every
package name, the `release.yml` repository guard and the published docs would have
to change together; and a personal scope (`@<username>`) is not a substitute, since
the [organisation transfer](/operations/org-transfer) is planned around the
`swipeline` name.

## 3. Create the automation token

On npmjs.com → **Access Tokens** → **Generate New Token** → **Granular Access
Token**:

| Field | Value |
|---|---|
| Name | `swipeline-release` |
| Expiration | 90 days |
| Permissions | Read and write |
| Packages and scopes | `@swipeline` (all packages), plus `create-swipeline` |
| Bypass 2FA | Yes — CI cannot answer a one-time password |

A classic automation token also works but grants every package the account can
reach; the granular token is the narrower choice. Note the expiration date
somewhere a calendar will see it: an expired token fails the release the same way
a missing one does.

## 4. Store it where the job runs

The `release` job declares `environment: npm-publish`, so the narrowest place is
a secret on that environment:

```bash
gh secret set NPM_TOKEN --env npm-publish --repo JoeyHammoth/Swipeline
gh secret list --env npm-publish --repo JoeyHammoth/Swipeline
```

A repository secret works too (`gh secret set NPM_TOKEN`), and then any workflow
can read it. Prefer the environment.

A secret whose name is right but whose value expired fails exactly like a missing
one, so re-read the expiration from step 3 now and put it on a calendar.

## 5. Tag the release

Publish first, then tag the version that shipped (`git tag -a v0.5.0 -m "0.5.0" && git push --tags`). The tag is what the docs archive reads: the next Docs run builds that tree under `/v0/` and puts an "Older versions" link in the current site's nav. No tag, no archive — the step is a no-op and nothing breaks.

## 6. Publish

The Release workflow runs on every push to `main`. With no changesets pending it
only builds and opens nothing. To publish `0.4.1`:

1. Merge the `chore: version packages` PR that `changesets/action` opened (or
   push one), which is the push that triggers publishing.
2. Watch the **A missing first-publish token stops here** step. With the secret
   from step 4 it passes and the next step publishes; without it, it fails before
   anything is uploaded and lists the versions npm does not have.
3. Watch the **Create release PR or publish** step; it runs `pnpm release`, which
   builds and calls `changeset publish`.
4. The next step, **Every published package version resolves on npm**, asks the
   registry for each manifest version and fails naming any package that did not
   arrive. A green job means all thirty-three are live.

To retry, re-run the Release workflow; a package that already published at that
version is skipped by changesets, and the verification step checks it again.

## 7. Verify by hand, once

Every package, not a sample: a half-published release is the failure the
preflight exists to prevent, and one resolving package proves only itself.

`pnpm verify:publish` runs the registry half of this list as one command — every
manifest version resolving, the scope existing, provenance on both manifest
shapes and one package installing away from the workspace — and names whichever
check fails. The npmjs.com page and the nightly `quickstart.yml` run below stay
manual.

- [ ] Every manifest version resolves — `pnpm publish:check:registry` asks the
      registry for all thirty-three, the same check the Release job runs after
      publishing. A partial publish fails it by name.
- [ ] Provenance reached both manifest shapes, a scoped package and the unscoped
      CLI:

      ```bash
      npm view @swipeline/core --json | jq '.dist.attestations'   # not null
      npm view create-swipeline --json | jq '.dist.attestations'  # not null
      ```

- [ ] The weekly check agrees — `pnpm npm:readiness` reports every manifest
      version resolving and the `@swipeline` scope existing. Its next scheduled
      run also comments once on [#67](https://github.com/JoeyHammoth/Swipeline/issues/67),
      which is what ends the adapter template's deferral.
- [ ] It installs away from the workspace, so neither the workspace nor the
      rewritten `workspace:*` dependencies are involved:

      ```bash
      cd "$(mktemp -d)" && npm init -y >/dev/null && npm install @swipeline/core@0.4.1
      node -e "import('@swipeline/core').then((m) => console.log(Object.keys(m).length))"
      ```

- [ ] On npmjs.com the package reads "Built and signed on GitHub Actions", and
      its repository link is the URL the packages advertise.
- [ ] The nightly `quickstart.yml` scaffolds and builds all five templates from
      the registry rather than from the workspace — the run is what proves a
      consumer can reach them, and it is green on the day after the publish.

## 8. Switch to trusted publishing

Only after every package exists:

- [ ] For each of the thirty-three packages: **Settings → Trusted publishing → GitHub
      Actions**, with repository `JoeyHammoth/Swipeline`, workflow `release.yml`
      and environment `npm-publish`.
- [ ] Remove `NODE_AUTH_TOKEN` from the changesets step, drop the
      **A missing first-publish token stops here** step, and delete both the
      `NPM_TOKEN` secret and the token on npmjs.com.
- [ ] Publish the next release and confirm the log has no token, the job still
      has `id-token: write`, and provenance is still attached.

## 9. Failure modes

| Symptom | Likely cause |
|---|---|
| **A missing first-publish token stops here** fails with a version list | No `NPM_TOKEN` in the `npm-publish` environment — step 4; the message links here |
| The same step fails with "the @swipeline npm scope does not exist" | The organisation was never created — step 2; a token cannot create it |
| A Release run sits at `waiting`, with no step run and no log | The `npm-publish` environment has a required reviewer. This is the approval prompt, not a fault. Approve it on the run page; GitHub fails an unapproved run after 30 days |
| A later Release run sits at `pending` with no jobs | An older run is `waiting` and holds the `release` concurrency group; only one run may wait in a group, and a newer one replaces the older, so pushes cancel each other instead of queueing. Find the holder with `gh api 'repos/JoeyHammoth/Swipeline/actions/runs?status=waiting'`, then approve it on the run page, or cancel it where the credential allows: `gh run cancel <id> --repo JoeyHammoth/Swipeline` answers `403 Resource not accessible by personal access token` unless it carries Actions write. A run from 2026-12-11 held the group for three days this way |
| `E404 Not Found` on publish | The scope is not owned by the token's account, or the token is scoped to other packages |
| `E403 Forbidden` | Token lacks write permission, or 2FA is not bypassed for automation |
| `E409 Conflict` | That version already exists — publish the fix as the next patch, do not reuse a version |
| Some packages resolve, others do not | The verification step names them; fix the cause and re-run Release |
| Published but no provenance | `NPM_CONFIG_PROVENANCE` unset, or `id-token: write` removed from the job |

## 10. Rollback

Within 72 hours, and with no dependents, `npm unpublish <package>@<version>` is
allowed; after that, patch forward or `npm deprecate`. The version number is
spent either way.

## After it lands

- [ ] Tick the first-publish item in [the roadmap](/roadmap).
- [ ] Record the run ID and the registry check result in
      [the 0.4.1 release notes](/releases/0.4.1).
- [ ] `quickstart.yml` stops resolving the workspace and starts installing from
      npm; confirm the nightly scaffold-and-build job stays green.
