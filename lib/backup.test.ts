import { describe, expect, it } from 'vitest';
import { Store } from './store';

const file = (app: string) => JSON.stringify({ app, root: { activeProfileId: 'p1', profiles: [{ id: 'p1', name: 'Ana' }] }, data: { p1: {} } });

describe('backupProfiles', () => {
  it('aceita backups com o nome atual e com o nome antigo do app', () => {
    for (const app of ['greefy', 'marca-texto']) expect(Store.backupProfiles(file(app)).map((p) => p.name)).toEqual(['Ana']);
  });
  it('recusa arquivos de outro app', () => {
    expect(() => Store.backupProfiles(file('outro'))).toThrow('backup do Greefy');
  });
});
