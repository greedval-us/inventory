import assert from 'node:assert/strict';

const handle = 'document.querySelector(\'[role="separator"][aria-label="Ширина бокового меню"]\')';
const sidebar = 'document.querySelector("aside").getBoundingClientRect()';
const workspace = 'document.querySelector("main").getBoundingClientRect()';
const savedWidth = 272;

export async function showWideSidebar(window, waitFor) {
  // Fit the runner's desktop and wait for Chromium to apply the resize before measuring the handle.
  window.setContentSize(1000, 680);
  await waitFor(`Math.abs(innerWidth - 1000) <= 1 && Math.abs(innerHeight - 680) <= 1 && ${handle}?.getClientRects().length`);
}

export async function checkSidebarWidth(window, evaluate, waitFor, phase) {
  async function expectWidth(width) {
    try {
      await waitFor(`Math.abs(${sidebar}.width - ${width}) <= 1 && Math.abs(${workspace}.left - ${width}) <= 1`);
    } catch (cause) {
      const actual = await evaluate(`({ sidebar: ${sidebar}.width, workspace: ${workspace}.left, viewport: innerWidth })`);
      throw new Error('Expected sidebar width ' + width + 'px, measured ' + JSON.stringify(actual), { cause });
    }
  }
  const columns = `Array.from(document.querySelectorAll('main .custom-columns th[data-kind]'),
    cell => Math.round(cell.getBoundingClientRect().width))`;
  if (phase === 'sidebarOrderRestart') {
    await expectWidth(savedWidth);
    await waitFor(columns + '.length === 2');
    window.setContentSize(640, 480);
    await waitFor(`innerWidth <= 760 && !${handle}?.getClientRects().length && ${sidebar}.width === innerWidth`);
    await showWideSidebar(window, waitFor);
    await expectWidth(savedWidth);
    return;
  }

  await evaluate(`Array.from(document.querySelectorAll('main .column-resize')).slice(0, 2)
    .forEach(handle => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })))`);
  await waitFor(columns + '.length === 2');
  const savedColumns = await evaluate(columns);
  const input = window.webContents.debugger;
  input.attach('1.3');
  try {
    async function dragTo(width, cancel = false) {
      const grid = 'document.querySelector("main .grid-scroll").clientWidth';
      const gridWidth = await evaluate(grid);
      const start = Math.round(await evaluate(sidebar + '.width'));
      const bounds = await evaluate(handle + '.getBoundingClientRect().toJSON()');
      const x = Math.round(bounds.left + bounds.width / 2);
      const y = Math.round(bounds.top + bounds.height / 2);
      const targetX = x + width - start;
      const mouse = (type, x, buttons) => input.sendCommand('Input.dispatchMouseEvent', {
        type, x, y, buttons, button: type === 'mouseMoved' && !buttons ? 'none' : 'left',
        clickCount: type === 'mouseMoved' ? 0 : 1,
      });
      await waitFor(`${handle}.contains(document.elementFromPoint(${x}, ${y}))`);
      await mouse('mouseMoved', x, 0);
      await mouse('mousePressed', x, 1);
      await waitFor(`document.activeElement === ${handle} && document.querySelector("main").style.width !== ""`);
      const middle = Math.round((start + width) / 2);
      await mouse('mouseMoved', x + middle - start, 1);
      await expectWidth(middle);
      assert.equal(await evaluate(grid), gridWidth, 'Перетаскивание меню не должно менять ширину таблиц на каждом шаге');
      await mouse('mouseMoved', targetX, 1);
      await expectWidth(width);
      assert.equal(await evaluate(grid), gridWidth);
      if (cancel) await press('Escape');
      await mouse('mouseReleased', targetX, 0);
      await expectWidth(cancel ? start : width);
      await waitFor('Math.abs(' + workspace + '.right - innerWidth) <= 1');
      if (cancel) assert.equal(await evaluate(grid), gridWidth);
      else await waitFor(grid + ' !== ' + gridWidth);
      assert.deepEqual(await evaluate(columns), savedColumns);
    }
    async function press(key) {
      for (const type of ['keyDown', 'keyUp']) {
        await input.sendCommand('Input.dispatchKeyEvent', { type, key, code: key });
      }
    }
    assert.ok(await evaluate(sidebar + '.width') < savedWidth, 'Исходная ширина меню должна отличаться от сохранённой');
    await dragTo(312);
    await dragTo(198, true);
    await dragTo(savedWidth);
    await evaluate(handle + '.focus()');
    await press('ArrowRight');
    await waitFor(sidebar + '.width > ' + savedWidth);
    await press('ArrowLeft');
    await expectWidth(savedWidth);
  } finally {
    input.detach();
  }
}
