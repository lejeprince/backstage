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

import { detectPackageManager, Yarn, Pnpm } from '@backstage/cli-node/alpha';
import { PortableTemplater } from './PortableTemplater';

jest.mock('@backstage/cli-node/alpha', () => ({
  ...jest.requireActual('@backstage/cli-node/alpha'),
  detectPackageManager: jest.fn(),
}));

describe('PortableTemplater', () => {
  it.each<{
    name: string;
    catalogs: Record<string, Record<string, string>>;
    expected: string;
  }>([
    { name: 'yarn', catalogs: { '': { react: '18' } }, expected: 'catalog:' },
    {
      name: 'pnpm',
      catalogs: { default: { react: '18' } },
      expected: 'catalog:',
    },
    {
      name: 'yarn',
      catalogs: { '': {}, default: { react: '19' } },
      expected: '^18.0.0',
    },
  ])(
    'uses only the implicit catalog for $name with $catalogs',
    async ({ name, catalogs, expected }) => {
      const manager = await (name === 'yarn' ? Yarn : Pnpm).create();
      manager.loadLockfile = jest.fn();
      manager.supportsBackstageVersionProtocol = async () => false;
      manager.readCatalogs = async () => catalogs;
      jest.mocked(detectPackageManager).mockResolvedValue(manager);
      const templater = await PortableTemplater.create();
      expect(templater.template("{{versionQuery 'react' '18.0.0'}}")).toBe(
        expected,
      );
    },
  );
});
