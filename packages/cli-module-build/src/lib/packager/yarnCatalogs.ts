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

import { readFile } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import { parse as parseYaml } from 'yaml';

/** The empty name denotes `catalog:`, distinct from `catalog:default`. */
export type YarnCatalogs = Record<string, Record<string, string>>;

const CATALOG_PROTOCOL = 'catalog:';

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

/**
 * Reads the catalogs from `.yarnrc.yml` in the workspace root. The `catalog`
 * field is the unnamed catalog, and `catalogs` holds the named ones.
 */
export async function readYarnCatalogs(
  workspaceRootDir: string,
): Promise<YarnCatalogs> {
  const rcPath = resolvePath(workspaceRootDir, '.yarnrc.yml');
  let contents: string;
  try {
    contents = await readFile(rcPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {};
    }
    throw error;
  }
  // Like Yarn, preserve unquoted ranges such as 1.10 as strings.
  const data = (parseYaml(contents, {
    schema: 'failsafe',
  }) ?? {}) as {
    catalog?: Record<string, string>;
    catalogs?: Record<string, Record<string, string>>;
  };
  return {
    ...(data.catalog ? { '': data.catalog } : {}),
    ...data.catalogs,
  };
}

/**
 * Replaces `catalog:` ranges in a package.json object with the ranges from the
 * catalogs, as `yarn pack` does. A dist workspace doesn't carry the catalogs
 * of the source workspace, so the ranges must be resolved before it's
 * installed.
 */
export function resolveYarnCatalogRanges(
  packageJson: { name?: string } & Partial<
    Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>
  >,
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
