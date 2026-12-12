# Security

**Do not open a public issue for a vulnerability.** Use GitHub private vulnerability reporting: <https://github.com/JoeyHammoth/Swipeline/security/advisories/new>. The full policy is in [`SECURITY.md`](https://github.com/JoeyHammoth/Swipeline/blob/main/SECURITY.md).

## Targets

| Stage | Target |
|---|---|
| Acknowledgement | 3 business days |
| Initial assessment | 7 business days |
| Critical or high fix in a published runtime package | 2 to 3 days after confirmation |
| Medium fix | Next regular release |

## Supply chain

- npm trusted publishing with provenance. No long-lived `NPM_TOKEN`.
- CI installs with a frozen lockfile.
- The licence policy blocks copyleft and source-available dependencies in published packages.
- CodeQL, dependency review, OpenSSF Scorecard and secret scanning run on the repository.
