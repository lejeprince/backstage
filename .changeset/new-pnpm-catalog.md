---
'@backstage/cli-module-new': patch
---

`backstage-cli new` now uses `catalog:` for dependencies of new packages listed in the unnamed Yarn catalog or the default pnpm catalog. This helps new packages comply with repository rules such as `pnpm/json-enforce-catalog`. The peer dependencies of new plugins keep the ranges of the templates, so that they keep accepting every supported React version.
