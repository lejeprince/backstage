---
'@backstage/cli-module-build': patch
---

Dist workspaces created with Yarn, for example by `build-workspace` and `package bundle`, now resolve `catalog:` dependency ranges from the catalogs in `.yarnrc.yml`, like `yarn pack` does. Previously the ranges were left unresolved, which made installing the dist workspace fail.
