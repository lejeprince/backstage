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
import * as tar from 'tar';
import { createMockDirectory } from '@backstage/backend-test-utils';
import { overrideTargetPaths } from '@backstage/cli-common/testUtils';
import { PackageGraph } from '@backstage/cli-node';
import {
  detectPackageManager,
  PackageManager,
} from '@backstage/cli-node/alpha';
import {
  createDistWorkspace,
  getDefaultWorkspaceFiles,
} from './createDistWorkspace';

jest.mock('@backstage/cli-node/alpha', () => ({
  ...jest.requireActual('@backstage/cli-node/alpha'),
  detectPackageManager: jest.fn(),
}));

function mockPackageManager(name: string, lockfileName: string) {
  jest.mocked(detectPackageManager).mockResolvedValue({
    name: () => name,
    lockfileName: () => lockfileName,
  } as Partial<PackageManager> as PackageManager);
}

function mockYarn(settings: Record<string, unknown>) {
  const run: PackageManager['run'] = async (args, options) => {
    const value = JSON.stringify(settings[args[2]]) ?? 'undefined';
    options?.onStdout?.(Buffer.from(`${value}\n`));
  };
  const manager = {
    name: () => 'yarn',
    lockfileName: () => 'yarn.lock',
    run: jest.fn(run),
    pack: jest.fn(),
  };
  jest
    .mocked(detectPackageManager)
    .mockResolvedValue(manager as Partial<PackageManager> as PackageManager);
  return manager;
}

describe('createDistWorkspace', () => {
  const mockDir = createMockDirectory();

  beforeEach(() => {
    overrideTargetPaths(mockDir.path);
    jest.spyOn(PackageGraph, 'listTargetPackages').mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('resolves root catalog dependencies even when all packages use yarn pack', async () => {
    const root = JSON.stringify({
      devDependencies: { typescript: 'catalog:' },
    });
    mockDir.setContent({
      'package.json': root,
      'yarn.lock': '# yarn',
      dist: {},
    });
    const yarn = mockYarn({ catalog: { typescript: '^5.9.0' } });
    await createDistWorkspace([], {
      targetDir: mockDir.resolve('dist'),
      alwaysPack: true,
    });
    const manifest = await readFile(
      mockDir.resolve('dist/package.json'),
      'utf8',
    );
    expect(yarn.run).toHaveBeenCalledTimes(1);
    expect(JSON.parse(manifest)).toEqual({
      devDependencies: { typescript: '^5.9.0' },
    });
    expect(await readFile(mockDir.resolve('package.json'), 'utf8')).toBe(root);
  });

  it('shares effective Yarn settings across the root and nested packages', async () => {
    const pkg = {
      name: 'backend',
      version: '1.0.0',
      dependencies: { react: 'catalog:' },
      publishConfig: {
        access: 'public' as const,
        devDependencies: { foo: 'catalog:tools' },
      },
    };
    mockDir.setContent({
      'package.json': JSON.stringify({
        dependencies: { react: 'catalog:', foo: 'catalog:tools' },
      }),
      'yarn.lock': '',
      packages: { backend: { 'package.json': JSON.stringify(pkg) } },
      dist: {},
    });
    jest
      .mocked(PackageGraph.listTargetPackages)
      .mockResolvedValue([
        { dir: mockDir.resolve('packages/backend'), packageJson: pkg },
      ]);
    const manager = mockYarn({
      catalog: { react: '18' },
      catalogs: { tools: { foo: '1.10' } },
    });
    await createDistWorkspace(['backend'], {
      targetDir: mockDir.resolve('dist'),
    });
    expect(manager.run).toHaveBeenCalledTimes(2);
    const nested = await readFile(
      mockDir.resolve('dist/packages/backend/package.json'),
      'utf8',
    );
    expect(JSON.parse(nested)).toMatchObject({
      dependencies: { react: '18' },
      devDependencies: { foo: '1.10' },
    });
    for (const key of ['catalog', 'catalogs']) {
      expect(manager.run).toHaveBeenCalledWith(
        ['config', 'get', key, '--json'],
        expect.anything(),
      );
    }
    const manifest = await readFile(
      mockDir.resolve('dist/package.json'),
      'utf8',
    );
    expect(JSON.parse(manifest).dependencies).toEqual({
      react: '18',
      foo: '1.10',
    });
  });

  it('reports a missing named catalog when Yarn prints undefined', async () => {
    mockDir.setContent({
      'package.json': JSON.stringify({
        dependencies: { react: 'catalog:default' },
      }),
      'yarn.lock': '',
      dist: {},
    });
    const yarn = mockYarn({});
    await expect(
      createDistWorkspace([], { targetDir: mockDir.resolve('dist') }),
    ).rejects.toThrow('react@catalog:default');
    expect(yarn.run).toHaveBeenCalledTimes(1);
  });

  it('lets Yarn bind catalog file paths to the root for nested packages', async () => {
    const pkg = {
      name: 'backend',
      version: '1.0.0',
      dependencies: { foo: 'catalog:local' },
    };
    const bound = 'file:./vendor/foo.tgz::locator=root%40workspace%3A.';
    mockDir.setContent({
      'package.json': '{"name":"root"}',
      'yarn.lock': '',
      packages: { backend: { 'package.json': JSON.stringify(pkg) } },
      package: {
        'package.json': JSON.stringify({
          ...pkg,
          dependencies: { foo: bound },
        }),
      },
      dist: {},
    });
    const dir = mockDir.resolve('packages/backend');
    jest
      .mocked(PackageGraph.listTargetPackages)
      .mockResolvedValue([{ dir, packageJson: pkg }]);
    const manager = mockYarn({
      catalogs: { local: { foo: 'file:./vendor/foo.tgz' } },
    });
    manager.pack.mockImplementation(async (file: string, cwd: string) => {
      expect(cwd).toBe(dir);
      await tar.create({ cwd: mockDir.path, file, gzip: true }, [
        'package/package.json',
      ]);
    });
    await createDistWorkspace(['backend'], {
      targetDir: mockDir.resolve('dist'),
    });
    const manifest = await readFile(
      mockDir.resolve('dist/packages/backend/package.json'),
      'utf8',
    );
    expect(JSON.parse(manifest).dependencies.foo).toBe(bound);
  });

  it('copies the root files that the package manager needs', async () => {
    mockDir.setContent({
      'package.json': '{}',
      'pnpm-lock.yaml': 'lockfileVersion: 9.0',
      'pnpm-workspace.yaml': 'packages: [packages/*]',
      'yarn.lock': '# yarn',
      dist: {},
    });

    mockPackageManager('pnpm', 'pnpm-lock.yaml');
    await createDistWorkspace([], { targetDir: mockDir.resolve('dist') });
    expect(mockDir.content({ path: 'dist', shouldReadAsText: true })).toEqual({
      'package.json': '{}',
      'pnpm-lock.yaml': 'lockfileVersion: 9.0',
      'pnpm-workspace.yaml': 'packages: [packages/*]',
    });

    mockDir.setContent({
      'package.json': '{}',
      'pnpm-workspace.yaml': 'packages: [packages/*]',
      'yarn.lock': '# yarn',
      dist: {},
    });
    const yarn = mockYarn({});
    await createDistWorkspace([], { targetDir: mockDir.resolve('dist') });
    expect(yarn.run).not.toHaveBeenCalled();
    expect(mockDir.content({ path: 'dist', shouldReadAsText: true })).toEqual({
      'package.json': '{}',
      'yarn.lock': '# yarn',
    });
  });
});

describe('getDefaultWorkspaceFiles', () => {
  const mockDir = createMockDirectory();

  beforeEach(() => {
    overrideTargetPaths(mockDir.path);
  });

  it('copies the lockfile, and fails without one', async () => {
    const yarn = {
      name: () => 'yarn',
      lockfileName: () => 'yarn.lock',
      getCommandHint: (args: string[]) => ['yarn', ...args].join(' '),
    };

    mockDir.setContent({ 'package.json': '{}', 'yarn.lock': '' });
    await expect(getDefaultWorkspaceFiles(yarn)).resolves.toEqual([
      'yarn.lock',
      'package.json',
    ]);

    mockDir.setContent({ 'package.json': '{}' });
    await expect(getDefaultWorkspaceFiles(yarn)).rejects.toThrow(
      "There is no yarn.lock in the workspace root, which the dist workspace is installed from. Run 'yarn install' to create it.",
    );
  });
});
