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

import { createMockDirectory } from '@backstage/backend-test-utils';
import { readYarnCatalogs, resolveYarnCatalogRanges } from './yarnCatalogs';

describe('yarnCatalogs', () => {
  const mockDir = createMockDirectory();

  beforeEach(() => {
    mockDir.clear();
  });

  it('reads the default and named catalogs, and resolves ranges from them', async () => {
    await expect(readYarnCatalogs(mockDir.path)).resolves.toEqual({});

    mockDir.setContent({
      '.yarnrc.yml': [
        'nodeLinker: node-modules',
        'catalog:',
        '  "@remixicon/react": ">=4.6.0 <4.9.0"',
        '  react: ^18.0.0',
        'catalogs:',
        '  testing:',
        '    "@testing-library/react": ^16.0.0',
        '',
      ].join('\n'),
    });
    const catalogs = await readYarnCatalogs(mockDir.path);
    expect(catalogs).toEqual({
      default: { '@remixicon/react': '>=4.6.0 <4.9.0', react: '^18.0.0' },
      testing: { '@testing-library/react': '^16.0.0' },
    });

    const packageJson = {
      name: 'pkg',
      dependencies: {
        '@remixicon/react': 'catalog:',
        '@backstage/core-plugin-api': 'workspace:^',
        lodash: '^4.17.21',
      },
      devDependencies: { '@testing-library/react': 'catalog:testing' },
      peerDependencies: { react: 'catalog:default' },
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
      "Unable to resolve 'missing@catalog:' in pkg, the 'default' catalog in .yarnrc.yml has no entry for it",
    );
  });
});
