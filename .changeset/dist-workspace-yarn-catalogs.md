---
'@backstage/cli-module-build': patch
---

`build-workspace` now resolves `catalog:` dependencies in the root and package manifests using Yarn's effective configuration, including inherited settings and environment variable substitutions. Previously, unresolved ranges could prevent the dist workspace from installing.
