import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DEFAULT_APPEARANCE, DESIGN_THEME_LABELS } from '../../src/shared/settings.js';

const designs = Object.keys(DESIGN_THEME_LABELS);
const customized = { fontFamily: 'manrope', fontSize: 20, primaryColor: '#7053a5', secondaryColor: '#bda6d5' };
const opener = '[data-action=choose-design]';
const dialog = 'dialog[open]';
const card = id => `[data-design-choice="${id}"]`;
const element = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';

function reachable(selector) {
  const target = document.querySelector(selector);
  if (!target || target.matches(':disabled')) return false;
  const box = target.getBoundingClientRect();
  return box.width > 0 && box.height > 0
    && target.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
}

async function galleryPreviews() {
  return Promise.all([...document.querySelectorAll('dialog[open] [data-design-choice]')].map(async button => {
    const id = button.dataset.designChoice;
    const art = button.querySelector('[data-landscape="' + id + '"]');
    const style = getComputedStyle(art);
    const { width, height } = art.getBoundingClientRect();
    const image = new Image();
    image.src = style.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)[1];
    await image.decode();
    return {
      id, label: button.textContent.trim(), selected: button.getAttribute('aria-pressed') === 'true',
      art: width > 0 && height > 0 && image.naturalWidth > 0,
      emblem: Boolean(button.querySelector('[data-design-emblem="' + id + '"]')),
      frame: style.backgroundImage + ' ' + style.backgroundPosition,
    };
  }));
}

function renderedDesign() {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const group = getComputedStyle(document.querySelector('.preference-group'));
  const icon = document.querySelector('.library-link [data-design-icon=library]');
  return {
    design: root.dataset.design, scheme: root.dataset.theme, font: style.fontFamily, size: style.fontSize,
    customColors: [root.hasAttribute('data-custom-primary'), root.hasAttribute('data-custom-secondary')],
    palette: [style.backgroundColor, group.backgroundColor, group.color], frame: group.borderRadius + ' ' + group.boxShadow,
    emblem: document.querySelector('.brand [data-design-emblem]')?.dataset.designEmblem,
    glyph: icon.innerHTML,
  };
}

async function captureGallery(window, evaluate, path) {
  const client = window.webContents.debugger;
  client.attach();
  try {
    await evaluate(`(async () => {
      await document.fonts.ready;
      await Promise.allSettled(document.querySelector('dialog[open]').getAnimations().map(a => a.finished));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    })()`);
    const { data } = await client.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true });
    assert.ok(data.length, 'Пустой снимок галереи');
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, Buffer.from(data, 'base64'));
  } finally { client.detach(); }
}

export async function checkDesignThemes(window, evaluate, waitFor, phase) {
  window.setOpacity(0);
  window.setSkipTaskbar(true);
  window.showInactive();
  const click = selector => evaluate(element(selector) + '.click()');
  const scrollTo = selector => evaluate(element(selector) + '.scrollIntoView({block:"center",behavior:"instant"})');
  const hit = selector => waitFor('(' + reachable + ')(' + JSON.stringify(selector) + ')');
  async function resize(width, height) {
    window.setContentSize(width, height);
    await waitFor(`Math.abs(innerWidth - ${width}) <= 1 && Math.abs(innerHeight - ${height}) <= 1`);
  }
  async function open() {
    await waitFor('Boolean(' + element(opener + ':enabled') + ')');
    await scrollTo(opener);
    await hit(opener);
    await click(opener);
    await waitFor('Boolean(' + element(dialog + ' ' + card('standard')) + ')');
  }
  async function select(id) {
    await scrollTo(card(id));
    await hit(card(id));
    await click(card(id));
    await waitFor('!' + element(dialog) + ' && document.documentElement.dataset.design === ' + JSON.stringify(id));
  }

  await resize(1120, 740);
  if (phase === 'designThemesRestart') {
    await waitFor('document.documentElement.dataset.design === "mass-effect"');
    assert.deepEqual(await evaluate('window.inventory.getAppearance()'), { ...customized, designTheme: 'mass-effect' });
    await open();
    assert.equal(await evaluate(element(card('mass-effect')) + '.getAttribute("aria-pressed")'), 'true');
    await select('standard');
    await waitFor('document.documentElement.style.getPropertyValue("--choice-primary") === "#7053a5"'
      + ' && document.documentElement.style.getPropertyValue("--choice-secondary") === "#bda6d5"');
    assert.deepEqual(await evaluate('window.inventory.getAppearance()'), { ...customized, designTheme: 'standard' });
    await click('[data-action=reset-appearance]');
    await waitFor('!document.querySelector(".settings-status") && document.documentElement.dataset.font === "system"');
    assert.deepEqual(await evaluate('window.inventory.getAppearance()'), DEFAULT_APPEARANCE);
    return;
  }

  await open();
  const previews = await evaluate('(' + galleryPreviews + ')()');
  assert.deepEqual(previews.map(p => p.id).sort(), [...designs].sort());
  for (const preview of previews) {
    assert.equal(preview.label, DESIGN_THEME_LABELS[preview.id]);
    assert.equal(preview.selected, preview.id === 'standard');
    assert.ok(preview.art && preview.emblem, 'Пейзаж и эмблема ' + preview.label);
  }
  assert.equal(new Set(previews.map(p => p.frame)).size, designs.length, 'Все шесть пейзажей различаются');
  if (process.env.INVENTORY_DESIGN_SCREENSHOT) await captureGallery(window, evaluate, process.env.INVENTORY_DESIGN_SCREENSHOT);
  const keyboard = window.webContents.debugger;
  keyboard.attach();
  try {
    for (const type of ['keyDown', 'keyUp']) {
      await keyboard.sendCommand('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
    await waitFor('!' + element(dialog) + ' && document.activeElement === ' + element(opener));
    assert.equal(await evaluate('document.documentElement.dataset.design'), 'standard');
  } finally { keyboard.detach(); }
  await open();
  await select('standard');
  await click('[data-palette="Ирис"]');
  for (const [name, value] of [['fontFamily', customized.fontFamily], ['fontSize', customized.fontSize]]) {
    await evaluate(`(() => { const input = ${element('select[name=' + name + ']')}; input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  }
  await waitFor('getComputedStyle(document.documentElement).fontSize === "20px"');
  await resize(640, 480);
  await open();
  for (const id of designs) {
    await scrollTo(card(id));
    await hit(card(id));
  }
  assert.ok(await evaluate(`[document.documentElement,document.querySelector('dialog[open]'),document.querySelector('.design-gallery')]
    .every(el => el.scrollWidth <= el.clientWidth + 1)`), 'Галерея без горизонтальной прокрутки при 640×480 и 20px');
  await select('standard');
  await resize(1120, 740);
  const light = new Map();
  for (const scheme of ['light', 'dark']) {
    await click(`input[name=theme][value=${scheme}]`);
    await waitFor('document.documentElement.dataset.theme === ' + JSON.stringify(scheme));
    const samples = [];
    for (const id of designs) {
      await open();
      await select(id);
      const sample = await evaluate('(' + renderedDesign + ')()');
      assert.equal(sample.design, id);
      assert.equal(sample.scheme, scheme);
      assert.equal(sample.emblem, id);
      assert.match(sample.font, /Inventory Manrope/);
      assert.equal(sample.size, '20px');
      assert.deepEqual(sample.customColors, [id === 'standard', id === 'standard']);
      if (scheme === 'light') light.set(id, sample.palette);
      else assert.notDeepEqual(sample.palette, light.get(id), DESIGN_THEME_LABELS[id] + ' меняет поверхности в тёмном режиме');
      samples.push(sample);
    }
    for (const key of ['frame', 'glyph', 'palette']) {
      assert.equal(new Set(samples.map(sample => JSON.stringify(sample[key]))).size, designs.length, 'Разные ' + key + ': ' + scheme);
    }
  }
  assert.deepEqual(await evaluate('window.inventory.getAppearance()'), { ...customized, designTheme: 'mass-effect' });
}
