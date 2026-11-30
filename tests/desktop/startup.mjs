import assert from 'node:assert/strict';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { app, dialog, ipcMain } from 'electron';
import { CHANNELS } from '../../src/shared/channels.js';

const mode = app.commandLine.getSwitchValue('startup-mode');
const profile = app.commandLine.getSwitchValue('user-data-dir');
const screenshot = app.commandLine.getSwitchValue('startup-screenshot');
assert.ok(['success', 'error'].includes(mode), 'Use --startup-mode=success or --startup-mode=error.');
assert.ok(isAbsolute(profile), 'An absolute temporary user data directory is required.');
assert.equal(dirname(realpathSync.native(profile)), realpathSync.native(tmpdir()));
assert.ok(basename(profile).startsWith(`inventory-startup-${mode}-`));
assert.ok(!screenshot || isAbsolute(screenshot), 'The screenshot path must be absolute.');
app.setPath('userData', profile);
app.setAppPath(fileURLToPath(new URL('../../', import.meta.url)));

function gate() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

const preferences = gate();
let records = gate();
let preferenceRequests = 0;
let recordRequests = 0;
const databaseError = 'Проверка startup: база временно недоступна.';
const register = ipcMain.handle.bind(ipcMain);
// Keep the real preload, services and SQLite database; delay replies and inject startup failures.
ipcMain.handle = (channel, handler) => register(channel, async (...args) => {
  if (channel === CHANNELS.GET_APPEARANCE) {
    preferenceRequests++;
    await preferences.promise;
    if (mode === 'error') throw new Error('Проверка startup: оформление временно недоступно.');
  }
  if (channel === CHANNELS.SEARCH_RECORD_GROUPS) {
    const request = ++recordRequests;
    await records.promise;
    if (mode === 'error' && request === 1) throw new Error(databaseError);
  }
  return handler(...args);
});

// A broken build must fail unattended, without a modal native error box.
dialog.showErrorBox = (title, message) => { console.error(`${title}: ${message}`); };
const watchdog = setTimeout(() => {
  console.error(`Startup fixture timed out: ${mode}`);
  app.exit(1);
}, 25000);

async function until(description, read, timeout = 8000) {
  const deadline = Date.now() + timeout;
  do {
    if (await read()) return;
    await delay(40);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
}

async function checkWindow(window) {
  const evaluate = expression => window.webContents.executeJavaScript(expression);
  const waitFor = (expression, description = expression) => until(description, () => evaluate(expression));
  const settingsLink = 'nav a[href="#/settings"]';
  const homeLink = 'nav a[href="#/"]';

  async function expectBlocked() {
    const state = await evaluate(`(() => {
      const screen = document.getElementById('startup-screen');
      const root = document.getElementById('app');
      const progress = screen?.querySelector('[role="progressbar"]');
      const style = screen && getComputedStyle(screen);
      const bounds = screen?.getBoundingClientRect();
      const target = document.querySelector(${JSON.stringify(settingsLink)});
      target?.focus();
      return {
        visible: Boolean(bounds?.width && bounds?.height && style.display !== 'none' && style.visibility !== 'hidden'),
        interceptsPointer: Boolean(document.elementFromPoint(innerWidth - 8, innerHeight - 8)?.closest('#startup-screen')),
        inert: root?.inert, hidden: root?.getAttribute('aria-hidden'),
        focusBlocked: Boolean(target && document.activeElement !== target),
        progress: Boolean(progress), named: Boolean(progress?.getAttribute('aria-label')),
        indeterminate: Boolean(progress && !progress.hasAttribute('aria-valuenow')),
      };
    })()`);
    assert.deepEqual(state, {
      visible: true, interceptsPointer: true, inert: true, hidden: 'true', focusBlocked: true,
      progress: true, named: true, indeterminate: true,
    });
    assert.equal(window.isVisible(), false, 'The fixture must keep its native window hidden.');
  }

  async function expectInteractive() {
    await waitFor("!document.getElementById('startup-screen')", 'startup screen removal');
    assert.equal(await evaluate("document.getElementById('app').inert"), false);
    assert.notEqual(await evaluate("document.getElementById('app').getAttribute('aria-hidden')"), 'true');
    assert.equal(await evaluate(`(() => {
      const target = document.querySelector(${JSON.stringify(settingsLink)});
      target.focus();
      return document.activeElement === target;
    })()`), true, 'Navigation must accept focus once startup finishes.');
  }

  await until('appearance IPC request', () => preferenceRequests > 0);
  await waitFor(`Boolean(document.querySelector(${JSON.stringify(settingsLink)}))`);
  await expectBlocked();
  const info = await evaluate('window.inventory.getInfo()');
  assert.equal(info.databasePath, join(profile, 'data', 'inventory.sqlite'));

  preferences.release();
  await until('registry IPC request', () => recordRequests > 0);
  await waitFor("document.getElementById('startup-message')?.textContent === 'Открываем реестр…'");
  await expectBlocked();
  if (screenshot) {
    await waitFor("document.querySelector('#startup-screen img')?.naturalWidth > 0");
    await evaluate('document.fonts.ready.then(() => true)');
    // Freeze a visible point in the indeterminate animation only for visual review.
    await evaluate(`new Promise(resolve => {
      for (const animation of document.querySelector('.startup-fill').getAnimations()) {
        animation.pause();
        animation.currentTime = 650;
      }
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
    })`);
    try {
      const capture = await window.webContents.capturePage();
      assert.equal(capture.isEmpty(), false, 'The startup screenshot must contain pixels.');
      mkdirSync(dirname(screenshot), { recursive: true });
      writeFileSync(screenshot, capture.toPNG());
    } finally {
      await evaluate("document.querySelector('.startup-fill').getAnimations().forEach(animation => animation.play())");
    }
  }

  records.release();
  await expectInteractive();
  // Record DOM changes as well as final states, so a briefly reinserted overlay fails.
  await evaluate(`(() => {
    window.startupRegressions = [];
    new MutationObserver(mutations => {
      const root = document.getElementById('app');
      if (document.getElementById('startup-screen') || root.inert || root.getAttribute('aria-hidden') === 'true'
        || mutations.some(mutation => Array.from(mutation.addedNodes).some(node =>
          node.nodeType === 1 && (node.id === 'startup-screen' || node.querySelector('#startup-screen'))))) {
        window.startupRegressions.push('Startup returned after it finished.');
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  })()`);

  if (mode === 'error') {
    await waitFor(`document.querySelector('.registry-content [role="alert"]')?.textContent === ${JSON.stringify(databaseError)}`);
    const requestsBeforeRetry = recordRequests;
    await evaluate(`(() => {
      const retry = Array.from(document.querySelectorAll('.registry-content button'))
        .find(button => button.textContent.trim() === 'Повторить');
      if (!retry || retry.disabled) throw new Error('The registry retry action is unavailable.');
      retry.click();
    })()`);
    await until('retry IPC request', () => recordRequests > requestsBeforeRetry);
  }
  const emptyRegistry = "document.querySelector('.registry-empty h2')?.textContent === 'Создайте первый раздел' && document.querySelector('.registry-content')?.getAttribute('aria-busy') === 'false'";
  await waitFor(emptyRegistry, 'the ready empty registry');
  assert.equal(await evaluate("Boolean(document.querySelector('.registry-content [role=alert]'))"), false);

  await evaluate(`document.querySelector(${JSON.stringify(settingsLink)}).click()`);
  await waitFor("document.querySelector('main h1')?.textContent === 'Настройки'");
  if (mode === 'error') {
    await waitFor("document.querySelector('.settings-feedback [role=alert]')?.textContent === 'Не удалось загрузить настройки оформления.'");
  }
  await expectInteractive();
  const requestsBeforeNavigation = recordRequests;
  records = gate();
  await evaluate(`document.querySelector(${JSON.stringify(homeLink)}).click()`);
  await until('registry request after navigation', () => recordRequests > requestsBeforeNavigation);
  await waitFor("document.querySelector('.registry-content')?.getAttribute('aria-busy') === 'true'");
  await expectInteractive();
  records.release();
  await waitFor(emptyRegistry, 'the registry after navigation');
  assert.deepEqual(await evaluate('window.startupRegressions'), []);
  assert.equal(window.isVisible(), false);
}

app.once('browser-window-created', (_event, window) => {
  window.show = () => {};
  window.showInactive = () => {};
  window.webContents.setBackgroundThrottling(false);
  window.webContents.once('did-finish-load', async () => {
    try {
      await checkWindow(window);
      clearTimeout(watchdog);
      console.log(`STARTUP_OK ${mode}`);
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});

await import('../../src/main/index.js');
