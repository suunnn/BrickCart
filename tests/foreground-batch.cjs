const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('src/index.html', 'utf8');
assert.match(
  html,
  /<button id="match">查找并读规格<\/button>\s*<button\s+id="matchForeground"[^>]*>\s*前台查找并读规格\s*<\/button>/
);
const controls = {};
const store = {};
const element = () => ({ value: '', dataset: {}, append() {}, replaceChildren() {} });
const document = { createElement: element, getElementById: (id) => (controls[id] ??= element()) };
const local = {
  get: async () => structuredClone(store),
  set: async (data) => Object.assign(store, structuredClone(data)),
};
const context = vm.createContext({
  assert,
  URL,
  document,
  store,
  chrome: { storage: { local } },
  navigator: { locks: { request() {} } },
  setTimeout: queueMicrotask,
});
vm.runInContext(
  ['core', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testForegroundBatch() {
  const nav = [];
  const focus = [];
  const waits = [];
  const random = [0, 0.999];
  let active = 1;
  let tab;
  let created = 0;
  let scenario = '';
  let elapsed = 0;
  Math.random = () => random.shift();
  Date.now = () => elapsed;
  globalThis.setTimeout = (fn, ms) => {
    if (ms === 250) {
      assert.match($('batchStatus').textContent, /前台查找并读规格 · 等待/);
      elapsed += ms;
      if (scenario === 'stop') {
        $('stop').onclick();
      }
    }
    fn();
  };
  const navigate = (id, options) => {
    if (options.active) {
      focus.push((active = id));
    }
    if (options.url) {
      assert.equal(id, 2);
      assert.equal(active, 2);
      nav.push(options.url);
      waits.push(elapsed);
      tab = { id, url: options.url, windowId: 10, status: 'complete' };
      if (scenario === 'login' && tab.url === itemURL('990111')) {
        tab.url = 'https://login.taobao.com/';
      }
    }
    return tab;
  };
  chrome.tabs = {
    getCurrent: async () => ({ id: 1, active: active === 1, windowId: 10 }),
    get: async (id) => {
      assert.equal(id, 2);
      return { ...tab, active: active === 2 };
    },
    create: async (options) => {
      created++;
      assert.equal(options.windowId, 10);
      return navigate(2, options);
    },
    update: async (id, options) => navigate(id, options),
  };
  chrome.scripting = { executeScript: async () => {} };
  const detail = (p) => ({
    shop: true,
    title: p + ' 零件',
    groups: [[{ label: '黑色1个' }, { label: '蓝色2个' }]],
  });
  send = async (task, req) => {
    assert.equal(active, 2);
    assert($('matchForeground').disabled && $('match').disabled);
    if (task === 'list') {
      assert.equal(tab.url, searchURL(req.p));
      if (scenario === 'switch') {
        active = 3;
      }
      if (scenario === 'gate') {
        throw Error('请完成页面验证');
      }
      const item = { id: '990' + req.p, title: req.p + ' 零件' };
      if (scenario === 'login') {
        Object.assign(item, { manual: true, inspectable: true });
      }
      return { items: [item], info: { exact: 1 } };
    }
    assert.equal(task, 'read');
    assert.equal(tab.url, itemURL(req.id));
    return detail(req.id.slice(3));
  };
  const part = (p, c = '11') => pendingPart(p, c, 5);
  const known = { ...part('104'), id: '990104', status: '待读规格' };
  store.project = {
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    name: 'test',
    rows: [part('101'), part('101', '7'), part('102'), part('103'), known, part('105')],
    batch: {
      settings: { groupSize: 3, minWait: 2, maxWait: 5 },
      selected: ['101/11', '101/7', '102/11', '103/11', '104/11'],
    },
  };
  await init();
  await rememberProduct({ ...rows[0], id: '990101' }, detail('101'));
  assert(!$('matchForeground').disabled);
  await $('matchForeground').onclick();
  assert.deepEqual(
    nav,
    ['101', '102', '103'].flatMap((p) => [searchURL(p), itemURL('990' + p)])
  );
  assert.deepEqual(waits, [0, 0, 2000, 2000, 7000, 7000]);
  assert.deepEqual(focus, [2, 1]);
  assert.equal(created, 1);
  assert.equal(rows[0].pick[0], '黑色1个');
  assert.equal(rows[1].pick[0], '蓝色2个');
  assert.equal(rows[2].searchInfo.source, 'find');
  assert($('batchStatus').textContent.startsWith('前台查找并读规格已暂停 · 4/5'));
  assert($('matchForeground').disabled && $('match').disabled);
  await init();
  await $('resumeBatch').onclick();
  assert.equal(nav.length, 7);
  assert.equal(nav.at(-1), itemURL('990104'));
  assert.equal(created, 1);
  assert.deepEqual(focus, [2, 1, 2, 1]);
  assert.equal(rows[4].status, '待确认');
  assert.equal(rows[5].status, '待查');
  assert(!pending && $('matchForeground').disabled);

  const runScenario = async (kind) => {
    active = 1;
    scenario = kind;
    nav.length = 0;
    store.project = {
      shopHost: 'shop100000001.taobao.com',
      version: '0.9.7',
      name: 'test',
      rows: [part('111'), part('112')],
    };
    await init();
    await $('matchForeground').onclick();
  };
  await runScenario('switch');
  assert.equal(active, 3);
  assert.equal(pending.index, 0);
  assert.deepEqual(nav, [searchURL('111')]);
  assert.match($('msg').textContent, /切换/);
  await runScenario('gate');
  assert.equal(active, 2);
  assert.equal(pending.index, 0);
  assert.deepEqual(nav, [searchURL('111')]);
  assert.match($('msg').textContent, /验证/);
  // A redirect on the detail page leaves the inspected candidate resumable in the original filter.
  $('status').value = '待查';
  await runScenario('login');
  assert.equal(pending.index, 0);
  assert.match($('msg').textContent, /登录/);
  assert.equal(rows[0].status, '待读规格');
  assert.equal(rows[1].status, '待查');
  assert.equal(store.project.rows[0].status, '待读规格');
  assert.match(rows[0].note, /登录/);
  assert.deepEqual(nav, [searchURL('111'), itemURL('990111')]);
  active = 1;
  scenario = '';
  tab.url = itemURL('990111');
  random.push(0.5);
  const start = elapsed;
  await $('resumeBatch').onclick();
  assert(!pending);
  assert.equal(active, 1);
  assert.equal(elapsed - start, 5000);
  assert.deepEqual(nav.slice(2), [itemURL('990111'), searchURL('112'), itemURL('990112')]);
  assert(rows.every((r) => r.groups.length === 1));
  assert.equal(visible().length, 2);
  random.push(0.5);
  await runScenario('stop');
  assert.equal(pending.index, 1);
  assert.deepEqual(nav, [searchURL('111'), itemURL('990111')]);
  assert.equal(rows[1].status, '待查');
  assert.match($('msg').textContent, /已停止/);
}

vm.runInContext(`(${testForegroundBatch})()`, context)
  .then(() =>
    console.log(
      'PASS foreground batch, active search and details, random waits, group resume, user switch, verification and stop'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
