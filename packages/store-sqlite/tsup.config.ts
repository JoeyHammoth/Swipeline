import { defineConfig } from 'tsup'

export default defineConfig({
  // tsup strips the `node:` prefix from builtin imports by default. Most bare
  // names still resolve, but `sqlite` only exists as `node:sqlite` — prefix-only —
  // so the built package would fail to load with ERR_MODULE_NOT_FOUND.
  removeNodeProtocol: false,
})
