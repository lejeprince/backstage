/*
 * Copyright 2026 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { PackageManager } from '@backstage/cli-node/alpha';

/** The empty name denotes `catalog:`, distinct from `catalog:default`. */
export type YarnCatalogs = Record<string, Record<string, string>>;

const CATALOG_PROTOCOL = 'catalog:';

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

type Manifest = { name?: string } & Partial<
  Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>
>;

/** Share effective settings across packages without invoking Yarn for unused sections. */
export function createYarnCatalogLoader(yarn: Pick<PackageManager, 'run'>) {
  const catalogs: YarnCatalogs = {};
  const loaded = new Set<string>();

  async function load(pkg: Manifest) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const spec of Object.values(pkg[field] ?? {})) {
        if (!spec.startsWith(CATALOG_PROTOCOL)) {
          continue;
        }
        const key = spec === CATALOG_PROTOCOL ? 'catalog' : 'catalogs';
        if (loaded.has(key)) {
          continue;
        }
        const chunks: Buffer[] = [];
        await yarn.run(['config', 'get', key, '--json'], {
          onStdout: chunk => chunks.push(chunk),
        });
        // Yarn prints the literal `undefined` for an absent setting.
        const output = Buffer.concat(chunks).toString('utf8').trim();
        const value = output === 'undefined' ? {} : JSON.parse(output);
        if (key === 'catalog') {
          catalogs[''] = value;
        } else {
          Object.assign(catalogs, value);
        }
        loaded.add(key);
      }
    }
  }

  return { catalogs, load };
}

// Yarn binds local catalog dependencies to the root workspace's locator.
// A plain string replacement would resolve them relative to the package.
export function needsYarnPack(pkg: Manifest, catalogs: YarnCatalogs): boolean {
  return DEPENDENCY_FIELDS.some(field =>
    Object.entries(pkg[field] ?? {}).some(([name, spec]) => {
      if (!spec.startsWith(CATALOG_PROTOCOL)) {
        return false;
      }
      const range = catalogs[spec.slice(CATALOG_PROTOCOL.length)]?.[name];
      return range && /^(file|link|portal):/.test(range);
    }),
  );
}

/**
 * Replaces `catalog:` ranges in a package.json object with the ranges from the
 * catalogs, as `yarn pack` does. A dist workspace doesn't carry the catalogs
 * of the source workspace, so the ranges must be resolved before it's
 * installed.
 */
export function resolveYarnCatalogRanges(
  packageJson: Manifest,
  catalogs: YarnCatalogs,
): boolean {
  let changed = false;
  for (const field of DEPENDENCY_FIELDS) {
    const deps = packageJson[field];
    if (!deps) {
      continue;
    }
    for (const [name, spec] of Object.entries(deps)) {
      if (!spec.startsWith(CATALOG_PROTOCOL)) {
        continue;
      }
      const catalogName = spec.slice(CATALOG_PROTOCOL.length);
      const range = catalogs[catalogName]?.[name];
      if (!range) {
        throw new Error(
          `Unable to resolve '${name}@${spec}' in ${
            packageJson.name ?? 'package.json'
          }, the ${
            catalogName ? `'${catalogName}'` : 'unnamed'
          } catalog in .yarnrc.yml has no entry for it`,
        );
      }
      deps[name] = range;
      changed = true;
    }
  }
  return changed;
}
