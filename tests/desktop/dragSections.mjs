import assert from 'node:assert/strict';

const sectionName = 'Периферия и комплектующие для рабочих мест и оборудования переговорных комнат';

async function createDragFixture(sectionName) {
  const api = window.inventory;
  const table = await api.createTable({ name: sectionName, fields: [{ label: 'Артикул', type: 'text' }] });
  await api.saveRecord({ tableId: table.id, values: { [table.fields[0].key]: 'Клавиатура-47503' } });
  const from = await api.saveCollection({ name: 'В работе', tableIds: [table.id] });
  const to = await api.saveCollection({ name: 'В резерве', tableIds: [] });
  return { tableId: table.id, fromId: from.id, toId: to.id };
}

function measureSectionLink(sourceSelector) {
  const link = document.querySelector(sourceSelector);
  const label = link.querySelector('span');
  const tree = link.closest('.library-tree');
  return {
    title: link.title,
    ellipsis: getComputedStyle(label).textOverflow,
    label: [label.clientWidth, label.scrollWidth],
    tree: [tree.clientWidth, tree.scrollWidth],
  };
}

// Dispatch Chromium DragEvents with a single transfer, as in one pointer gesture.
export async function performDrop(sourceSelector, targetSelector, external = false, measureHover, targetFraction = 0.5) {
  const source = document.querySelector(sourceSelector);
  const transfer = new DataTransfer();
  function event(name, element, fraction = 0.5) {
    const rect = element.getBoundingClientRect();
    return new DragEvent(name, {
      bubbles: true, cancelable: true, dataTransfer: transfer,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height * fraction,
    });
  }
  if (external) {
    transfer.setData('text/plain', source.title);
  } else {
    source.dispatchEvent(event('dragstart', source));
    await Promise.resolve();
  }
  const target = document.querySelector(targetSelector);
  if (!target) throw new Error('Не найдена область переноса ' + targetSelector);
  const over = event('dragover', target, targetFraction);
  target.dispatchEvent(over);
  await Promise.resolve();
  const hover = measureHover?.(sourceSelector);
  target.dispatchEvent(event('drop', target, targetFraction));
  if (!external) source.dispatchEvent(event('dragend', source));
  return { accepted: over.defaultPrevented, hover };
}

export async function checkDragSections(window, evaluate, waitFor) {
  window.setContentSize(1060, 720);
  await waitFor('innerWidth > 1000');
  const { tableId, fromId, toId } = await evaluate(`(${createDragFixture})(${JSON.stringify(sectionName)})`);
  const source = 'nav [data-drag-section="' + tableId + '"]';
  const collection = id => 'nav [data-drop-collection="' + id + '"]';
  const inCollection = id => collection(id) + ' [data-drag-section="' + tableId + '"]';
  const group = 'main [data-section-id="' + tableId + '"]';
  const element = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const visible = selector => waitFor(element(selector) + '?.getClientRects().length');
  async function click(selector) {
    await visible(selector);
    await evaluate(element(selector) + '.click()');
  }
  async function drop(target, external = false, measureHover = false) {
    await waitFor(element(source) + '?.draggable');
    const args = [source, target, external].map(value => JSON.stringify(value)).join(',');
    const { accepted, hover } = await evaluate(`(${performDrop})(${args},${measureHover ? measureSectionLink : 'undefined'})`);
    assert.equal(accepted, !external, 'Принимается только перенос своего раздела');
    return hover;
  }
  function measure() {
    return evaluate(`(${measureSectionLink})(${JSON.stringify(source)})`);
  }
  function assertTruncation({ title, ellipsis, label, tree }, state) {
    assert.equal(title, sectionName, state);
    assert.ok(tree[1] <= tree[0] + 1, `${state}: ширина дерева ${tree[0]}, ширина содержимого ${tree[1]}`);
    assert.equal(ellipsis, 'ellipsis', state);
    assert.ok(label[1] > label[0], `${state}: ширина подписи ${label[0]}, ширина текста ${label[1]}`);
  }
  async function findRecord() {
    await visible('main input[name=query]');
    await evaluate(`(() => {
      const search = document.querySelector('main input[name=query]');
      search.value = '47503';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitFor(element(group) + "?.textContent.includes('Клавиатура-47503')");
  }
  await click('nav a[href="#/settings"]');
  await visible('input[name=theme]');
  await click('nav a[href="#/"]');
  await click(collection(fromId) + ' [data-action=open-collection]');
  await visible(group);
  await drop(collection(toId), true);
  await visible(inCollection(fromId));
  await drop(collection(toId));
  await visible(inCollection(toId));
  await waitFor('!' + element(group));
  await click(collection(toId) + ' [data-action=open-collection]');
  await findRecord();

  const grouped = await measure();
  const hover = await drop('nav [data-action=ungroup-dragged-section]', false, true);
  await waitFor(element(source) + ' && !' + element(inCollection(toId)));
  await waitFor('!' + element(group));
  assertTruncation(grouped, 'В коллекции');
  assertTruncation(hover, 'Над областью «Без коллекции»');
  assertTruncation(await measure(), 'Без коллекции');

  window.setContentSize(640, 480);
  await waitFor('innerWidth <= 760');
  await click('[data-action=toggle-navigation]');
  await visible(source);
  assertTruncation(await measure(), 'Без коллекции в компактном меню');
  window.setContentSize(1060, 720);
  await waitFor('innerWidth > 1000');

  await click('nav a[href="#/"]');
  await findRecord();
  await click(source);
  await waitFor(element('main h1') + '?.textContent === ' + JSON.stringify(sectionName));

  await drop('nav [data-action=delete-dragged-section]');
  await waitFor(element('dialog .confirm-message') + '?.textContent.includes(' + JSON.stringify(sectionName) + ')');
  await click('dialog [data-action=cancel-delete]');
  await waitFor('!document.querySelector("dialog[open]")');
  await visible(source);
  await drop('nav [data-action=delete-dragged-section]');
  await click('dialog [data-action=confirm-delete-section]');
  await waitFor('location.hash === "#/" && !' + element(source));
  const result = await evaluate("window.inventory.searchRecords({ query: '47503' })");
  assert.equal(result.total, 0);
}
