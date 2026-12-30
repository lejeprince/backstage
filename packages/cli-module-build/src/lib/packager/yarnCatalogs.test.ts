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
  const yarn = { run: jest.fn() };

  beforeEach(() => {
    mockDir.clear();
  });

  it('propagates read errors other than a missing config file', async () => {
    mockDir.setContent({ 'not-a-directory': '' });
    await expect(
      readYarnCatalogs(mockDir.resolve('not-a-directory'), yarn),
    ).rejects.toMatchObject({ code: 'ENOTDIR' });
  });

  it('preserves unquoted version ranges as written', async () => {
    mockDir.setContent({
      '.yarnrc.yml': 'catalog:\n  react: 18\n  foo: 1.10\n',
    });
    const pkg = {
      name: 'pkg',
      dependencies: { react: 'catalog:', foo: 'catalog:' },
    };
    resolveYarnCatalogRanges(pkg, await readYarnCatalogs(mockDir.path, yarn));
    expect(pkg.dependencies).toEqual({ react: '18', foo: '1.10' });
  });

  it('distinguishes the unnamed catalog from one named default', async () => {
    mockDir.setContent({
      '.yarnrc.yml':
        'catalog:\n  react: ^18\ncatalogs:\n  default:\n    react: ^19\n',
    });
    const pkg = {
      name: 'pkg',
      dependencies: { react: 'catalog:' },
      devDependencies: { react: 'catalog:default' },
    };
    resolveYarnCatalogRanges(pkg, await readYarnCatalogs(mockDir.path, yarn));
    expect(pkg.dependencies.react).toBe('^18');
    expect(pkg.devDependencies.react).toBe('^19');

    mockDir.setContent({ '.yarnrc.yml': 'catalog:\n  react: ^18\n' });
    const catalogs = await readYarnCatalogs(mockDir.path, yarn);
    expect(() =>
      resolveYarnCatalogRanges(
        { dependencies: { react: 'catalog:default' } },
        catalogs,
      ),
    ).toThrow('react@catalog:default');
  });

  it('reads the default and named catalogs, and resolves ranges from them', async () => {
    await expect(readYarnCatalogs(mockDir.path, yarn)).resolves.toEqual({});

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
    const catalogs = await readYarnCatalogs(mockDir.path, yarn);
    expect(catalogs).toEqual({
      '': { '@remixicon/react': '>=4.6.0 <4.9.0', react: '^18.0.0' },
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
