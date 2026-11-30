import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { build } from 'esbuild';
import { effectScope, nextTick, reactive, shallowRef } from 'vue';

const compiled = await build({
  entryPoints: [fileURLToPath(new URL('../../src/renderer/startup/useStartupScreen.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue'],
});
const module = { exports: {} };
new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { useStartupScreen } = module.exports;

function setup(t, { route = 'home', loading = true, theme, appearance, routing, registry } = {}) {
  const nodes = new Map();
  for (const id of ['app', 'startup-screen', 'startup-message']) {
    const attributes = new Map(id === 'app' ? [['inert', ''], ['aria-hidden', 'true']]
      : id === 'startup-screen' ? [['aria-busy', 'true']] : []);
    nodes.set(id, {
      textContent: '',
      remove() { nodes.delete(id); },
      removeAttribute(name) { attributes.delete(name); },
      setAttribute(name, value) { attributes.set(name, value); },
      getAttribute(name) { return attributes.get(name) ?? null; },
      hasAttribute(name) { return attributes.has(name); },
    });
  }
  const document = { getElementById: id => nodes.get(id) ?? null };
  const calls = { theme: 0, appearance: 0, routing: 0 };
  const stores = {
    theme: { load() { calls.theme++; return theme?.(); } },
    appearance: { load() { calls.appearance++; return appearance?.(); } },
    registry: registry ?? reactive({ loading, ready: false, error: '' }),
    router: {
      currentRoute: shallowRef({ name: route }),
      isReady() { calls.routing++; return routing?.() ?? Promise.resolve(); },
    },
  };
  const scope = effectScope();
  const startup = scope.run(() => useStartupScreen(stores, document));
  t.after(() => scope.stop());
  return { ...stores, ...startup, scope, calls, nodes, app: nodes.get('app'), message: nodes.get('startup-message') };
}

function assertBlocked(state) {
  assert.equal(state.nodes.has('startup-screen'), true);
  assert.equal(state.app.hasAttribute('inert'), true);
  assert.equal(state.app.hasAttribute('aria-hidden'), true);
}

function assertRevealed(state) {
  assert.equal(state.nodes.has('startup-screen'), false);
  assert.equal(state.app.hasAttribute('inert'), false);
  assert.equal(state.app.hasAttribute('aria-hidden'), false);
}

for (const route of ['home', 'section', 'collection']) {
  test(`startup on ${route} waits for both preferences and the first registry load`, async t => {
    const theme = Promise.withResolvers();
    const appearance = Promise.withResolvers();
    const state = setup(t, { route, theme: () => theme.promise, appearance: () => appearance.promise });
    state.start();
    await nextTurn();
    assertBlocked(state);
    assert.match(state.message.textContent, /настройки/i);
    theme.resolve();
    await nextTurn();
    assertBlocked(state);
    appearance.resolve();
    await nextTurn();
    assertBlocked(state);
    assert.match(state.message.textContent, /реестр/i);
    state.registry.ready = true;
    await nextTick();
    assertBlocked(state);
    state.registry.loading = false;
    await nextTick();
    assertRevealed(state);
  });
}

test('startup waits for router readiness before revealing the initial page', async t => {
  const routing = Promise.withResolvers();
  const state = setup(t, { route: undefined, loading: false, routing: () => routing.promise });
  state.start();
  await nextTurn();
  assertBlocked(state);
  assert.match(state.message.textContent, /интерфейс/i);
  state.router.currentRoute.value = { name: 'section' };
  state.registry.loading = true;
  routing.resolve();
  await nextTurn();
  assertBlocked(state);
  state.registry.loading = false;
  await nextTick();
  assertRevealed(state);
});

test('an already loaded registry stays blocked until both preference requests settle', async t => {
  const theme = Promise.withResolvers();
  const appearance = Promise.withResolvers();
  const state = setup(t, { loading: false, theme: () => theme.promise, appearance: () => appearance.promise });
  state.start();
  await nextTurn();
  assertBlocked(state);
  theme.resolve();
  await nextTurn();
  assertBlocked(state);
  appearance.resolve();
  await nextTurn();
  assertRevealed(state);
});

test('failed preferences and a failed registry reveal the existing error state', async t => {
  const state = setup(t, {
    theme: () => Promise.reject(new Error('Theme unavailable')),
    appearance: () => { throw new Error('Appearance unavailable'); },
  });
  state.start();
  await nextTurn();
  assertBlocked(state);
  state.registry.error = 'Не удалось прочитать записи.';
  state.registry.loading = false;
  await nextTick();
  assert.equal(state.registry.ready, false);
  assert.equal(state.registry.error, 'Не удалось прочитать записи.');
  assertRevealed(state);
});

test('a settings route does not wait for registry loading that never starts', async t => {
  const state = setup(t, { route: 'settings' });
  state.start();
  await nextTurn();
  assert.equal(state.registry.loading, true);
  assertRevealed(state);
});

test('router failures keep an accessible explanation in the startup screen', async t => {
  const theme = Promise.withResolvers();
  const state = setup(t, {
    theme: () => theme.promise,
    routing: () => Promise.reject(new Error('Route unavailable')),
  });
  state.start();
  await nextTurn();
  assertBlocked(state);
  assert.match(state.message.textContent, /не удалось.*приложение/i);
  assert.equal(state.nodes.get('startup-screen').getAttribute('aria-busy'), 'false');
  assert.equal(state.nodes.get('startup-screen').getAttribute('data-state'), 'error');
  const explanation = state.message.textContent;
  theme.resolve();
  state.registry.loading = false;
  await nextTurn();
  assertBlocked(state);
  assert.equal(state.message.textContent, explanation);
});

test('disposing startup ignores pending preferences and router responses', async t => {
  const theme = Promise.withResolvers();
  const routing = Promise.withResolvers();
  const state = setup(t, { theme: () => theme.promise, routing: () => routing.promise });
  state.start();
  await nextTurn();
  state.scope.stop();
  const message = state.message.textContent;
  theme.resolve();
  routing.resolve();
  state.registry.loading = false;
  await nextTurn();
  assertBlocked(state);
  assert.equal(state.message.textContent, message);
});

test('disposing startup while waiting for registry removes its subscription', async t => {
  const loading = shallowRef(true);
  let reads = 0;
  const state = setup(t, { registry: { get loading() { reads++; return loading.value; } } });
  state.start();
  await nextTurn();
  state.scope.stop();
  const previousReads = reads;
  loading.value = false;
  await nextTick();
  assert.equal(reads, previousReads);
  assertBlocked(state);
});

test('startup starts once and releases its registry subscription after finishing', async t => {
  const loading = shallowRef(true);
  let reads = 0;
  const state = setup(t, { registry: { get loading() { reads++; return loading.value; } } });
  state.start();
  state.start();
  await nextTurn();
  loading.value = false;
  await nextTick();
  assertRevealed(state);
  const previousReads = reads;
  loading.value = true;
  state.start();
  await nextTurn();
  assert.equal(reads, previousReads);
  assert.deepEqual(state.calls, { theme: 1, appearance: 1, routing: 1 });
  assertRevealed(state);
});

test('a disposed startup never begins loading', async t => {
  const state = setup(t);
  state.scope.stop();
  state.start();
  await nextTurn();
  assert.deepEqual(state.calls, { theme: 0, appearance: 0, routing: 0 });
  assertBlocked(state);
});
