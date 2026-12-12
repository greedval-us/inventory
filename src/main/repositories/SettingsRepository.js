/** @typedef {'theme' | 'appearance'} SettingKey */

export class SettingsRepository {
  /** @param {{ open(): import('node:sqlite').DatabaseSync }} database */
  constructor(database) {
    this.database = database;
  }

  /** @param {SettingKey} key */
  get(key) {
    const value = this.database.open().prepare('SELECT value FROM app_settings WHERE key = ?').get(key)?.value;
    if (value !== undefined && typeof value !== 'string') throw new TypeError('Неверный формат настройки.');
    return value;
  }

  /**
   * @param {SettingKey} key
   * @param {string} value
   */
  set(key, value) {
    this.database.open().prepare(`
      INSERT INTO app_settings (key, value) VALUES (?, ?)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value
    `).run(key, value);
  }
}
