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

import { resolveYarnCatalogRanges } from './yarnCatalogs';

describe('yarnCatalogs', () => {
  it('distinguishes the unnamed catalog from one named default', () => {
    const pkg = {
      name: 'pkg',
      dependencies: { react: 'catalog:' },
      devDependencies: { react: 'catalog:default' },
    };
    resolveYarnCatalogRanges(pkg, {
      '': { react: '^18' },
      default: { react: '^19' },
    });
    expect(pkg.dependencies.react).toBe('^18');
    expect(pkg.devDependencies.react).toBe('^19');
  });

  it('resolves catalog ranges without changing other protocols', () => {
    const catalogs = {
      '': { '@remixicon/react': '>=4.6.0 <4.9.0', react: '^18.0.0' },
      testing: { '@testing-library/react': '^16.0.0' },
    };
    const packageJson = {
      name: 'pkg',
      dependencies: {
        '@remixicon/react': 'catalog:',
        '@backstage/core-plugin-api': 'workspace:^',
        lodash: '^4.17.21',
      },
      devDependencies: { '@testing-library/react': 'catalog:testing' },
      peerDependencies: { react: 'catalog:' },
    };
    resolveYarnCatalogRanges(packageJson, catalogs);
    expect(packageJson).toEqual({
      name: 'pkg',
      dependencies: {
        '@remixicon/react': '>=4.6.0 <4.9.0',
        '@backstage/core-plugin-api': 'workspace:^',
        lodash: '^4.17.21',
      },
      devDependencies: { '@testing-library/react': '^16.0.0' },
      peerDependencies: { react: '^18.0.0' },
    });

    const missing = { name: 'pkg', dependencies: { missing: 'catalog:' } };
    expect(() => resolveYarnCatalogRanges(missing, catalogs)).toThrow(
      "Unable to resolve 'missing@catalog:' in pkg, the unnamed catalog in .yarnrc.yml has no entry for it",
    );
  });
});
