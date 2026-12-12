import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// These rows live only in the temporary desktop smoke profile.
async function seedRegistry() {
  const api = window.inventory;
  const [disks, docs] = await api.listTables();
  for (const [table, values] of [
    [disks, ['Samsung 870 EVO', 1024, 'SATA', true]],
    [disks, ['Toshiba Canvio', 2048, 'USB', false]],
    [docs, ['Акт приёма № 245', 'Поставка комплектующих']],
    [docs, ['Гарантийный талон', 'Сервисный отдел']],
  ]) {
    await api.saveRecord({ tableId: table.id, values: Object.fromEntries(table.fields.map((f, i) => [f.key, values[i]])) });
  }
}

function isReachable(selector) {
  const element = document.querySelector(selector);
  if (!element) return false;
  const box = element.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return box.width > 0 && box.height > 0 && !!hit && element.contains(hit);
}

export async function checkLayout(window, evaluate, waitFor) {
  const reachable = selector => '(' + isReachable.toString() + ')(' + JSON.stringify(selector) + ')';
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const dir = process.env.INVENTORY_SCREENSHOTS;
  // A transparent, inactive window lets Chromium composite the optional captures on Windows.
  window.webContents.setBackgroundThrottling(false);
  if (dir) {
    window.setOpacity(0);
    window.setSkipTaskbar(true);
    window.showInactive();
  }
  async function capture(name) {
    if (!dir) return;
    const client = window.webContents.debugger;
    client.attach();
    try {
      await evaluate('document.fonts.ready.then(() => new Promise(requestAnimationFrame))');
      await waitFor(`!document.getAnimations().some(a =>
        (a.pending || a.playState === 'running') && Number.isFinite(a.effect?.getComputedTiming().endTime)
      )`);
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      const { data } = await client.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true });
      assert.ok(data?.length, 'Empty screenshot: ' + name);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name + '.png'), Buffer.from(data, 'base64'));
    } finally {
      client.detach();
    }
  }
  async function resize(width, height) {
    window.setContentSize(width, height);
    await waitFor(`Math.abs(innerWidth-${width}) <= 1 && Math.abs(innerHeight-${height}) <= 1`);
  }
  async function openRegistry(theme) {
    await click('a[href="#/settings"]');
    const choice = 'input[name="theme"][value="' + theme + '"]:enabled';
    await waitFor('Boolean(document.querySelector(' + JSON.stringify(choice) + '))');
    await click(choice);
    await waitFor('document.documentElement.dataset.theme === ' + JSON.stringify(theme) +
      ' && Boolean(document.querySelector(' + JSON.stringify(choice + ':checked') + '))');
    await click('a[href="#/"]');
    await waitFor("document.querySelector('main')?.innerText.includes('Samsung 870 EVO')");
  }
  async function checkFrame() {
    assert.ok(await evaluate('[document.documentElement, document.body].every(e => e.scrollWidth <= innerWidth + 1 && e.scrollHeight <= innerHeight + 1)'), 'The document should fit the window');
    await waitFor(reachable('[data-action="new-record"]'));
    await waitFor(reachable('input[name="query"]'));
  }

  await evaluate('(' + seedRegistry.toString() + ')()');
  await resize(1180, 760);
  await openRegistry('light');
  await capture('registry-light');
  await checkFrame();
  assert.ok(await evaluate(`[...document.querySelectorAll('.workspace, .registry-content, .grid-scroll')].every(
    el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1
  )`), 'Ordinary sections should fit the desktop content area');
  await openRegistry('dark');
  await capture('registry-dark');
  await resize(640, 480);
  await capture('registry-compact');
  await checkFrame();
  await waitFor("document.querySelector('.registry-content').scrollHeight <= document.querySelector('.registry-content').clientHeight + 1");
  const menu = '[data-action="toggle-navigation"]';
  await waitFor(reachable(menu));
  await click(menu);
  await waitFor(reachable('nav a[href="#/settings"]'));
  await click('nav a[href="#/settings"]');
  await waitFor('Boolean(document.querySelector("input[name=theme]:checked"))');
  await click(menu);
  await waitFor(reachable('nav a[href="#/"]'));
  await click('nav a[href="#/"]');
  await waitFor(reachable('[data-action="new-record"]'));

  const id = await evaluate(`(async () => {
    const fields = Array.from({length: 14}, (_, i) => ({label: 'Характеристика ' + (i + 1), type: 'text'}));
    const table = await window.inventory.createTable({name: 'Спецификации', fields});
    for (let n = 1; n <= 30; n++) {
      const values = Object.fromEntries(table.fields.map((f, index) => [f.key, index === 0 ? 'Позиция ' + n : 'A-' + index]));
      if (n <= 10) values[table.fields[1].key] = Array(n === 1 ? 120 : n % 3 + 3).fill('USB').join('\\n');
      await window.inventory.saveRecord({tableId: table.id, values});
    }
    return table.id;
  })()`);
  await evaluate(`location.hash = '#/sections/${id}'`);
  await waitFor("document.querySelector('th:nth-child(14)')?.textContent.includes('14')");
  await checkFrame();
  const next = 'button[aria-label="Следующая страница — Спецификации"]';
  const previous = 'button[aria-label="Предыдущая страница — Спецификации"]';
  const firstCell = "document.querySelector('tbody tr td')?.textContent.trim()";
  const shortRowsFit = `(() => {
    const area = document.querySelector('.registry-content');
    const card = area.querySelector('.registry-card');
    const row = card?.querySelector('tbody tr');
    if (!row || area.scrollHeight > area.clientHeight + 1) return false;
    const free = area.getBoundingClientRect().bottom - parseFloat(getComputedStyle(area).paddingBottom)
      - card.getBoundingClientRect().bottom;
    return free < row.getBoundingClientRect().height + 1;
  })()`;
  await waitFor(firstCell + " === 'Позиция 30' && document.querySelectorAll('tbody tr').length < 30");
  await waitFor(shortRowsFit);
  await waitFor(reachable(next + ':enabled'));
  const pageBar = "document.querySelector('.registry-card nav[aria-label]')";
  assert.ok(await evaluate(`(() => {
    const bar = ${pageBar};
    const grid = document.querySelector('.grid-scroll');
    return bar?.nextElementSibling === grid && bar.getBoundingClientRect().bottom <= grid.getBoundingClientRect().top + 1;
  })()`), 'The page controls should appear directly above the table');
  const pageRange = pageBar + ".querySelector('[aria-live]').textContent.trim()";
  const pageRows = await evaluate("document.querySelectorAll('tbody tr').length");
  assert.equal(await evaluate(pageRange), `1–${pageRows} из 30`);
  await click(next);
  await waitFor(firstCell + "?.startsWith('Позиция ') && " + firstCell + " !== 'Позиция 30'");
  assert.equal(await evaluate(pageRange), `${pageRows + 1}–${Math.min(30, pageRows * 2)} из 30`);
  await waitFor(reachable(previous + ':enabled'));
  await click(previous);
  await waitFor(firstCell + " === 'Позиция 30'");
  assert.ok(await evaluate(`(() => {
    const grid = document.querySelector('.grid-scroll');
    grid.scrollLeft = grid.scrollWidth;
    return ['auto','scroll'].includes(getComputedStyle(grid).overflowX) && grid.scrollLeft > 0;
  })()`), 'Wide data should scroll inside its table');
  await click('[data-action="new-record"]');
  await waitFor('Boolean(document.querySelector("dialog[open] [name=f_14]"))');
  await capture('record-compact');
  for (const selector of ['dialog [name=f_14]', 'dialog [data-action="save-record"]', 'dialog [aria-label="Закрыть"]']) {
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({behavior:"instant", block:"nearest"})');
    await waitFor(reachable(selector));
  }
  await click('dialog [aria-label="Закрыть"]');
  await waitFor('!document.querySelector("dialog[open]")');
  const debuggerClient = window.webContents.debugger;
  debuggerClient.attach();
  try {
    // A wide table already on screen should switch scrollbars just like a newly opened table.
    for (const mode of ['active', 'none']) {
      await debuggerClient.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: mode }] });
      await waitFor('matchMedia("(forced-colors: ' + mode + ')").matches');
      assert.ok(await evaluate(`(() => {
        const grid = document.querySelector('.grid-scroll');
        const reference = document.createElement('div');
        // Match the grid's fractional height so both client heights round alike at 150% scaling.
        reference.style.cssText = 'position: absolute; width: 60px; overflow-x: scroll;';
        reference.style.height = grid.getBoundingClientRect().height + 'px';
        document.body.append(reference);
        const expected = reference.offsetHeight - reference.clientHeight;
        reference.remove();
        return grid.scrollWidth > grid.clientWidth && grid.offsetHeight - grid.clientHeight === expected;
      })()`), 'Existing table should keep its scrollbar when forced colors are ' + mode);
    }
    await debuggerClient.sendCommand('Emulation.setEmulatedMedia', { features: [{name: 'prefers-reduced-motion', value: 'reduce'}] });
    await waitFor("matchMedia('(prefers-reduced-motion: reduce)').matches");
    assert.ok(await evaluate(`[...document.querySelectorAll('nav a, main button')].every(el => {
      const style = getComputedStyle(el);
      return style.transitionProperty === 'none' || style.transitionDuration.split(',').every(t => parseFloat(t) <= 0.001);
    })`), 'Reduced motion should disable visible control transitions');
  } finally {
    debuggerClient.detach();
  }

  const rowCount = "document.querySelectorAll('tbody tr').length";
  const fitsVertically = `[document.querySelector('.registry-content'), document.querySelector('.grid-scroll')].every(
    el => el && el.scrollHeight <= el.clientHeight + 1
  )`;
  await resize(640, 720);
  await waitFor(rowCount + ' > ' + pageRows);
  await waitFor(shortRowsFit);
  const tallWindowRows = await evaluate(rowCount);
  await resize(640, 480);
  await waitFor(rowCount + ' < ' + tallWindowRows);
  await waitFor(shortRowsFit);

  // The last ten records in display order contain multiline cells of different heights.
  let seen = 0;
  const pages = [];
  while (seen < 30) {
    await waitFor(firstCell + ' === ' + JSON.stringify('Позиция ' + (30 - seen)));
    await waitFor(fitsVertically);
    const labels = await evaluate("[...document.querySelectorAll('tbody tr td:first-child')].map(td => td.textContent.trim())");
    assert.deepEqual(labels, Array.from({ length: labels.length }, (_, i) => 'Позиция ' + (30 - seen - i)));
    const range = `${seen + 1}–${seen + labels.length} из 30`;
    assert.equal(await evaluate(pageRange), range);
    pages.push({ first: labels[0], range });
    seen += labels.length;
    if (seen < 30) {
      await waitFor(reachable(next + ':enabled'));
      await click(next);
    }
  }
  await waitFor('document.querySelector(' + JSON.stringify(next) + ').disabled');
  assert.equal(await evaluate(rowCount), 1, 'The oversized record should have a page to itself');
  await click('tbody [data-action="edit-record"]');
  await waitFor('document.querySelector("dialog textarea[name=f_2]")?.value.split("\\n").length === 120');
  await click('dialog [aria-label="Закрыть"]');
  await waitFor('!document.querySelector("dialog[open]")');
  for (const page of pages.slice(0, -1).reverse()) {
    await waitFor(reachable(previous + ':enabled'));
    await click(previous);
    await waitFor(firstCell + ' === ' + JSON.stringify(page.first));
    await waitFor(fitsVertically);
    assert.equal(await evaluate(pageRange), page.range);
  }
  await waitFor('document.querySelector(' + JSON.stringify(previous) + ').disabled');
}
