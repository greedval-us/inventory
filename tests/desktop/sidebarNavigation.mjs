import assert from 'node:assert/strict';
import { performDrop } from './dragSections.mjs';
import { checkSidebarWidth } from './sidebarWidth.mjs';

const sections = {
  main: 'Основной кабель', spare: 'Запасные блоки', network: 'Сетевой кабель',
  panels: 'Панели', backup: 'Запасной кабель', tester: 'Кабельный тестер',
};
const collections = { office: 'Офис', warehouse: 'Склад', empty: 'Кабельный шкаф' };
const recordCode = 'Серийный-913';

async function seed(sectionNames, collectionNames, code) {
  const api = window.inventory;
  const groups = {};
  for (const [key, name] of Object.entries(collectionNames)) {
    groups[key] = await api.saveCollection({ name, tableIds: [] });
  }
  const memberships = {
    main: groups.office, spare: groups.office, network: groups.office, panels: groups.warehouse,
  };
  for (const [key, name] of Object.entries(sectionNames)) {
    const table = await api.createTable({
      name, collectionId: memberships[key]?.id ?? null, fields: [{ label: 'Номер', type: 'text' }],
    });
    if (key === 'spare') await api.saveRecord({ tableId: table.id, values: { [table.fields[0].key]: code } });
  }
}

export async function checkSidebarNavigation(window, evaluate, waitFor, phase) {
  window.setContentSize(1100, 760);
  await waitFor('innerWidth > 1000');
  const node = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  async function click(selector) {
    await waitFor(node(selector) + '?.getClientRects().length');
    await evaluate(node(selector) + '.click()');
  }
  async function fill(selector, value) {
    await waitFor(node(selector) + '?.getClientRects().length');
    await evaluate('(() => { const input = ' + node(selector) + '; input.value = ' + JSON.stringify(value)
      + '; input.dispatchEvent(new Event("input", { bubbles: true })); })()');
  }
  async function expectTitles(selector, ...titles) {
    const actual = 'Array.from(document.querySelectorAll(' + JSON.stringify(selector)
      + ')).filter(el => el.getClientRects().length).map(el => el.title)';
    await waitFor('JSON.stringify(' + actual + ') === ' + JSON.stringify(JSON.stringify(titles)));
  }
  async function drop(source, target, after) {
    await waitFor(node(source) + '?.draggable && ' + node(target) + '?.getClientRects().length');
    const result = await evaluate('(' + performDrop + ')(' + JSON.stringify(source) + ','
      + JSON.stringify(target) + ', false, undefined, ' + (after ? 0.75 : 0.25) + ')');
    assert.ok(result.accepted, 'Перенос ' + source + ' на ' + target);
  }
  if (phase === 'sidebarOrder') {
    await click('nav a[href="#/settings"]');
    await waitFor(node('input[name=theme]') + '?.getClientRects().length');
    await evaluate('(' + seed + ')(' + [sections, collections, recordCode].map(x => JSON.stringify(x)).join(',') + ')');
    await click('nav a[href="#/"]');
  }
  await waitFor('document.querySelectorAll("main .registry-card").length > 1');
  await checkSidebarWidth(window, evaluate, waitFor, phase);

  const { office, warehouse, empty } = collections;
  const { main, spare, network, panels, backup, tester } = sections;
  const groupLinks = 'nav [data-action=open-collection]';
  const sectionLinks = 'nav [data-drag-section]';
  const group = name => groupLinks + '[title="' + name + '"]';
  const link = name => sectionLinks + '[title="' + name + '"]';
  const collectionList = await evaluate('window.inventory.listCollections()');
  const groupNode = name => 'nav [data-drop-collection="' + collectionList.find(c => c.name === name).id + '"]';
  const inGroup = name => groupNode(name) + ' [data-drag-section]';
  const ungrouped = 'nav .ungrouped-node [data-drag-section]';

  if (phase === 'sidebarOrder') {
    await expectTitles(groupLinks, office, warehouse, empty);
    await drop(group(office), group(warehouse), true);
    await expectTitles(groupLinks, warehouse, office, empty);
    await drop(group(empty), group(warehouse), false);
    await expectTitles(groupLinks, empty, warehouse, office);
    await expectTitles(inGroup(office), main, spare, network);
    await expectTitles(inGroup(warehouse), panels);

    await drop(link(main), link(network), true);
    await expectTitles(inGroup(office), spare, network, main);
    await drop(link(tester), link(backup), false);
    await expectTitles(ungrouped, tester, backup);
    await drop(link(network), link(panels), true);
    await expectTitles(inGroup(warehouse), panels, network);
    await drop(link(backup), link(panels), false);
    await expectTitles(inGroup(warehouse), backup, panels, network);
    await drop(link(panels), link(tester), true);
  }
  await expectTitles(groupLinks, empty, warehouse, office);
  await expectTitles(inGroup(warehouse), backup, network);
  await expectTitles(inGroup(office), spare, main);
  await expectTitles(ungrouped, tester, panels);
  if (phase === 'sidebarOrder') return;

  const collapse = groupNode(office) + ' [data-action=toggle-collection]';
  const collapseAll = 'nav [data-action=collapse-all-collections]';
  const sidebarSearch = 'nav input[data-action=search-sidebar-sections]';
  const registrySearch = 'main input[name=query]';
  await fill(registrySearch, recordCode);
  await waitFor(node('main tbody') + '?.textContent.includes(' + JSON.stringify(recordCode) + ')');
  await click(collapse);
  await expectTitles(inGroup(office));
  await click(collapseAll);
  await expectTitles(groupLinks, empty, warehouse, office);
  await expectTitles(sectionLinks, tester, panels);
  await fill(sidebarSearch, 'КаБеЛ');
  await waitFor('!' + node(collapseAll));
  await expectTitles(groupLinks, warehouse, office);
  await expectTitles(sectionLinks, backup, network, main, tester);
  await drop(link(tester), link(main) + ' span', false);
  await expectTitles(inGroup(office), tester, main);
  assert.equal(await evaluate(node(registrySearch) + '.value'), recordCode);
  assert.ok(await evaluate(node('main tbody') + '.textContent.includes(' + JSON.stringify(recordCode) + ')'));
  await fill(sidebarSearch, recordCode);
  await expectTitles(sectionLinks);
  await waitFor(node('nav') + '.innerText.includes("Разделы не найдены")');
  await click('nav [data-action=clear-sidebar-search]');
  await expectTitles(groupLinks, empty, warehouse, office);
  await expectTitles(sectionLinks, panels);
  assert.equal(await evaluate(node(sidebarSearch) + '.value'), '');
  assert.equal(await evaluate(node(collapse) + '.getAttribute("aria-expanded")'), 'false');
  await click(collapse);
  await expectTitles(inGroup(office), spare, tester, main);

  window.setContentSize(640, 480);
  await waitFor('innerWidth <= 760');
  await click('[data-action=toggle-navigation]');
  await click(collapseAll);
  await expectTitles(sectionLinks, panels);
  await fill(sidebarSearch, 'СНОВНОЙ');
  await expectTitles(sectionLinks, main);
  await click(link(main));
  await waitFor(node('main h1') + '?.textContent === ' + JSON.stringify(main));
  await waitFor(node('[data-action=toggle-navigation]') + '.getAttribute("aria-expanded") === "false"');
}
