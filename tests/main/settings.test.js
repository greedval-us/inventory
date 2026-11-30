import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApplicationServices } from '../../src/main/createApplicationServices.js';
import { migrate } from '../../src/main/database/migrate.js';
import { DEFAULT_APPEARANCE } from '../../src/shared/settings.js';

test('сохраняет тему и оформление в профиле и читает настройки после перезапуска', t => {
  const userData = mkdtempSync(join(tmpdir(), 'inventory-settings-'));
  t.after(() => rmSync(userData, { recursive: true, force: true }));
  const options = { userData, name: 'Inventory', version: '0.1.0' };
  const first = createApplicationServices(options);
  try {
    assert.equal(first.settings.getTheme(), 'system');
    assert.equal(first.settings.setTheme('dark'), 'dark');
    assert.deepEqual(first.settings.getAppearance(), DEFAULT_APPEARANCE);
    const appearance = { designTheme: 'mass-effect', fontSize: 20, fontFamily: 'harry-potter', primaryColor: '#9a4411', secondaryColor: null };
    for (const designTheme of ['standard', 'cyberpunk', 'witcher', 'sith', 'harry-potter', 'mass-effect']) {
      assert.equal(first.settings.setAppearance({ ...appearance, designTheme }).designTheme, designTheme);
      assert.equal(first.settings.getTheme(), 'dark');
    }
    for (let fontSize = 12; fontSize <= 20; fontSize++) {
      const saved = first.settings.setAppearance({ ...appearance, fontSize, primaryColor: '#9A4411' });
      assert.deepEqual(saved, { ...appearance, fontSize });
      assert.deepEqual(first.settings.getAppearance(), saved);
    }
    for (const patch of [{ fontSize: 11 }, { fontSize: 21 }, { fontSize: 19.5 }, { fontSize: '20' }, { fontFamily: 'other' },
      { primaryColor: 'red' }, { secondaryColor: '#fff' }, { custom: true }, { designTheme: 'dark' },
      { designTheme: null }, { designTheme: 'constructor' }]) {
      assert.throws(() => first.settings.setAppearance({ ...appearance, ...patch }), TypeError);
    }
    assert.throws(() => first.settings.setTheme('unknown'));
    assert.deepEqual(first.info, {
      name: 'Inventory', version: '0.1.0', databasePath: join(userData, 'data', 'inventory.sqlite'),
    });
  } finally {
    first.close();
  }
  const second = createApplicationServices(options);
  try {
    assert.equal(second.settings.getTheme(), 'dark');
    assert.deepEqual(second.settings.getAppearance(), {
      designTheme: 'mass-effect', fontSize: 20, fontFamily: 'harry-potter', primaryColor: '#9a4411', secondaryColor: null,
    });
    second.settings.setAppearance(DEFAULT_APPEARANCE);
    assert.deepEqual(second.settings.getAppearance(), DEFAULT_APPEARANCE);
    assert.equal(second.settings.getAppearance().designTheme, 'standard');
    assert.equal(second.settings.getTheme(), 'dark');
  } finally {
    second.close();
  }
});

test('оформление из старой базы сохраняет шрифт и цвета в стандартном дизайне', t => {
  const userData = mkdtempSync(join(tmpdir(), 'inventory-old-appearance-'));
  t.after(() => rmSync(userData, { recursive: true, force: true }));
  const options = { userData, name: 'Inventory', version: '1' };
  const original = createApplicationServices(options);
  const legacy = { fontSize: 18, fontFamily: 'manrope', primaryColor: '#12abef', secondaryColor: '#ada123' };
  original.settings.setTheme('light');
  const path = original.info.databasePath;
  original.close();
  const db = new DatabaseSync(path);
  try {
    db.prepare("INSERT INTO app_settings(key, value) VALUES('appearance', ?)").run(JSON.stringify(legacy));
  } finally { db.close(); }
  const reopened = createApplicationServices(options);
  try {
    assert.equal(reopened.settings.getTheme(), 'light');
    assert.deepEqual(reopened.settings.getAppearance(), { ...legacy, designTheme: 'standard' });
  } finally { reopened.close(); }
});

test('миграция отклоняет чужую базу и сохраняет её схему', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE existing_data (name TEXT)');
    assert.throws(() => migrate(db), /Несовместимая база/);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0);
    assert.deepEqual(db.prepare('SELECT name FROM sqlite_schema').all().map(row => row.name), ['existing_data']);
  } finally {
    db.close();
  }
});
