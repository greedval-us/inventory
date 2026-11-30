import assert from 'node:assert/strict';

const sourceName = 'Стенды';
const copyName = sourceName + ' (копия)';
const fullCopyName = sourceName + ' (копия 2)';
const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';

export async function checkCopySection(evaluate, waitFor, phase) {
  const copyButton = q('[data-action="copy-section"]');
  const nameInput = q('dialog[open] input[name=sectionName]');
  const collectionInput = q('dialog[open] select[name=collectionId]');
  const includeRecords = q('dialog[open] input[name=includeRecords]');
  async function open(id, name) {
    await evaluate("location.hash = '#/sections/' + " + id);
    await waitFor(q('main h1') + '?.textContent === ' + JSON.stringify(name));
  }
  async function startCopy() {
    await waitFor('Boolean(' + copyButton + ')');
    await evaluate(copyButton + '.click()');
    await waitFor('Boolean(' + nameInput + ')');
  }
  if (phase === 'copySection') {
    const source = await evaluate(`(async () => {
      const api = window.inventory;
      const a = await api.saveCollection({ name: 'Лаборатория', tableIds: [] });
      await api.saveCollection({ name: 'Филиал', tableIds: [] });
      const table = await api.createTable({ name: 'Стенды', collectionId: a.id, fields: [
        { label: 'Статус', type: 'select', options: ['Свободен', 'Занят'], required: true, hint: 'Выберите состояние' },
        { label: 'Проверка', type: 'date' },
      ] });
      await api.saveRecord({ tableId: table.id, values: {f_1: 'Занят'} });
      await api.saveRecord({ tableId: table.id, values: {f_1: 'Свободен', f_2: '2026-10-19'} });
      return table;
    })()`);
    await open(source.id, sourceName);
    await startCopy();
    assert.equal(await evaluate(nameInput + '.value'), copyName);
    assert.equal(await evaluate(includeRecords + '.checked'), false);
    assert.equal(await evaluate(collectionInput + '.selectedOptions[0].textContent'), 'Лаборатория');
    await evaluate(q('dialog[open] .sheet-close') + '.click()');
    await waitFor('!' + nameInput);
    assert.ok(!(await evaluate('window.inventory.listTables()')).some(t => t.name === copyName));
    await startCopy();
    await evaluate(`(() => {
      const select = document.querySelector('dialog[open] select[name=collectionId]');
      select.selectedIndex = [...select.options].findIndex(o => o.textContent === 'Филиал');
      select.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await evaluate(q('[data-action="confirm-copy-section"]') + '.click()');
    await waitFor(q('main h1') + '?.textContent === ' + JSON.stringify(copyName));
    await waitFor(q('.empty-section') + "?.textContent.includes('Записей пока нет')");
    const copy = (await evaluate('window.inventory.listTables()')).find(t => t.name === copyName);
    assert.deepEqual(copy.fields, source.fields);
    await evaluate(q('[data-action="manage-section"]') + '.click()');
    const copyLabel = q('dialog[open] [data-field-key=f_2] input[name=fieldLabel]');
    await waitFor(copyLabel + '?.value === "Проверка"');
    await evaluate('(() => {const el=' + copyLabel + ';el.value="Проверка филиала";'
      + 'el.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await evaluate(q('dialog[open] [data-action="save-section"]') + '.click()');
    await waitFor(q('main [data-sort-key=f_2]') + '?.textContent.includes("Проверка филиала")');
    await open(source.id, sourceName);
    await evaluate(q('main [data-sort-key=f_1]') + '.click()');
    await waitFor(q('th[aria-sort=ascending] [data-sort-key=f_1]') + ' !== null');
    await evaluate('window.inventory.setColumnWidth({tableId:' + source.id + ', fieldKey:"f_1", width:190})');
    await evaluate('(() => {const input=' + q('input[name=query]') + '; input.value="Занят"; input.dispatchEvent(new Event("input", {bubbles:true}));})()');
    await waitFor("document.querySelectorAll('.record-grid tbody tr').length === 1 && document.querySelector('.record-grid tbody td')?.textContent === 'Занят'");
    await startCopy();
    assert.equal(await evaluate(nameInput + '.value'), fullCopyName);
    await evaluate(includeRecords + '.click()');
    await evaluate(q('[data-action="confirm-copy-section"]') + '.click()');
    await waitFor(q('main h1') + '?.textContent === ' + JSON.stringify(fullCopyName));
  }
  const tables = await evaluate('window.inventory.listTables()');
  const original = tables.find(t => t.name === sourceName);
  const copy = tables.find(t => t.name === copyName);
  const fullCopy = tables.find(t => t.name === fullCopyName);
  assert.deepEqual(fullCopy.fields, original.fields);
  assert.ok(copy && original && copy.id !== original.id);
  assert.equal(original.fields[1].label, 'Проверка');
  assert.deepEqual(copy.fields, [original.fields[0], { ...original.fields[1], label: 'Проверка филиала' }]);
  const target = (await evaluate('window.inventory.listCollections()')).find(c => c.name === 'Филиал');
  assert.equal(copy.collectionId, target.id);
  const records = table => evaluate('window.inventory.searchRecords({tableId:' + table.id + '})').then(result => result.rows);
  const sourceRows = await records(original);
  const copiedRows = await records(fullCopy);
  assert.equal(copiedRows.length, 2);
  assert.deepEqual(copiedRows.map(row => row.values), sourceRows.map(row => row.values));
  assert.ok(copiedRows.every(row => sourceRows.every(source => source.id !== row.id)));
  await open(fullCopy.id, fullCopyName);
  await waitFor(q('th[aria-sort=ascending] [data-sort-key=f_1]') + ' !== null');
  await waitFor(q('.record-grid col') + '?.style.width === "190px"');
  await waitFor("document.querySelectorAll('.record-grid tbody tr').length === 2");
  await open(copy.id, copyName);
  await waitFor(q('.empty-section') + "?.textContent.includes('Записей пока нет')");
  await waitFor(q('main [data-sort-key=f_2]') + '?.textContent.includes("Проверка филиала")');
  await waitFor(q('nav a[href="#/sections/' + copy.id + '"]') + '?.textContent.includes(' + JSON.stringify(copyName) + ')');
}
