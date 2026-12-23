const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const context = vm.createContext({
  assert,
  URL,
  navigator: { locks: { request() {} } },
  setTimeout: queueMicrotask,
});
vm.runInContext(
  ['core', 'batch', 'app'].map((k) => fs.readFileSync('src/' + k + '.js', 'utf8')).join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testSearchTabs() {
  shopHost = 'shop100000001.taobao.com';
  stage = () => {};
  const row = { p: '15100' };
  const url = searchURL(row.p);
  let active = 1;
  let tab;
  let created = 0;
  let scenario = '';
  globalThis.chrome = {
    tabs: {
      getCurrent: async () => ({ id: 1, windowId: 10, active: active === 1 }),
      get: async (id) => {
        assert.equal(id, 2);
        return { ...tab, active: active === 2 };
      },
      create: async (options) => {
        created++;
        if (options.active) {
          active = 2;
        }
        return (tab = { id: 2, windowId: 10, status: 'complete', url: options.url });
      },
      update: async (id, options) => {
        if (options.active) {
          active = id;
        }
        if (options.url) {
          assert.equal(id, 2);
          tab.url = options.url;
        }
        return tab;
      },
    },
  };
  send = async (task, args, id) => {
    assert.equal(id, 2);
    assert.equal(task, 'list');
    assert.equal(tab.url, url);
    assert.equal(active, scenario === 'background' ? 1 : 2);
    if (scenario === 'switch') {
      active = 3;
    }
    if (scenario === 'gate') {
      throw Error('需要登录或完成页面验证');
    }
    if (scenario === 'closed') {
      throw Error('Frame with ID 0 was removed.');
    }
    return { items: [{ title: '零件 15100' }], info: { exact: 1 } };
  };
  scenario = 'background';
  for (const mode of ['single', 'lookup', 'find']) {
    await searchShop(row, mode);
    assert.equal(active, 1);
  }
  scenario = 'retry';
  await searchShop(row, 'single', true);
  assert.equal(active, 1);
  scenario = 'switch';
  await searchShop(row, 'single', true);
  assert.equal(active, 3);
  active = 1;
  scenario = 'gate';
  await assert.rejects(searchShop(row, 'single', true), /验证/);
  assert.equal(active, 2);
  active = 1;
  scenario = 'closed';
  await assert.rejects(searchShop(row, 'single', true), /搜索页已关闭/);
  assert.equal(created, 1);
}

vm.runInContext(`(${testSearchTabs})()`, context)
  .then(() =>
    console.log(
      'PASS 15100 search tab focus, reuse, batch, user switch, verification and closed frame'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
