const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const manifest = JSON.parse(fs.readFileSync('src/manifest.json', 'utf8'));
assert.equal(manifest.name, '积木选件 · BrickCart');
assert.equal(manifest.action.default_title, '打开' + manifest.name);
assert.deepEqual(manifest.host_permissions, ['https://*.taobao.com/*']);
assert(!('optional_host_permissions' in manifest));
const html = fs.readFileSync('src/index.html', 'utf8');
assert(html.includes('<title>' + manifest.name + '</title>'));
assert.doesNotMatch(html, /id="region"|海外店铺|world\.taobao|defaultShop|恢复默认店铺/);
for (const id of ['shopUrl', 'showShops', 'shopList', 'applyShop', 'manageShops', 'shopDialog']) {
  assert(html.includes('id="' + id + '"'));
}
assert.match(
  html,
  /id="applyShop"[^>]*>应用店铺<\/button>\s*<button\s+id="manageShops"[^>]*>\s*店铺管理/
);
const dialogMarkup = html.match(/<dialog id="shopDialog"[^>]*>([\s\S]*?)<\/dialog>/)[1];
assert.match(dialogMarkup, /id="clearShops"[^>]*>清空已保存店铺/);
assert.equal(html.match(/id="clearShops"/g).length, 1);
const controls = {};
const store = {};
const requests = [];
const links = [];
const element = (tag) => ({
  tag,
  value: '',
  dataset: {},
  children: [],
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === 'object') {
        node.parentElement = this;
      }
    }
    this.children.push(...nodes);
  },
  remove() {
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
  },
  querySelector(selector) {
    for (const child of this.children) {
      const match = child.tag === selector ? child : child.querySelector?.(selector);
      if (match) {
        return match;
      }
    }
    return null;
  },
  showModal() {
    this.open = true;
  },
  close() {
    this.open = false;
  },
  replaceChildren() {
    this.children = [];
  },
  click() {
    return this.onclick();
  },
  focus() {
    document.activeElement = this;
  },
  contains(node) {
    return this.children.includes(node);
  },
  get firstElementChild() {
    return this.children[0];
  },
  get lastElementChild() {
    return this.children.at(-1);
  },
});
const document = {
  createElement: element,
  getElementById: (id) => (controls[id] ??= element('div')),
  body: { innerText: '' },
  querySelectorAll: (s) => (s === 'a[href]' ? links : []),
};
const local = {
  get: async (key) => ({ [key]: structuredClone(store[key]) }),
  set: async (data) => {
    if (store.fail) {
      throw Error('quota');
    }
    Object.assign(store, structuredClone(data));
  },
};
let permissionCalls = 0;
const chrome = {
  storage: { local },
  get permissions() {
    permissionCalls++;
    throw Error('Unexpected runtime permission API');
  },
  scripting: {
    executeScript: async ({ args, func }) => {
      requests.push(args);
      return [{ result: await func(...args) }];
    },
  },
};
const ctx = vm.createContext({
  assert,
  URL,
  document,
  store,
  chrome,
  requests,
  links,
  structuredClone,
  TextDecoder,
  TextEncoder,
  AbortSignal,
  settle: () => new Promise((resolve) => setImmediate(resolve)),
  location: new URL('https://item.taobao.com/item.htm?id=12345678'),
  getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  navigator: { locks: { request() {} } },
  setTimeout: queueMicrotask,
});
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  ctx
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testShopHistory() {
  const host = 'shop987654321.taobao.com';
  const root = 'https://' + host + '/';
  const oldKey = 'catalog:100000001';
  const link = root + 'index.htm?spm=ignored#home';
  const original = 'shop100000001.taobao.com';
  const oldRoot = shopLink(original);
  const apply = async (url) => {
    $('shopUrl').value = url;
    $('shopUrl').oninput();
    await $('applyShop').click();
  };
  await init();
  assert($('showShops').disabled && $('clearShops').disabled && $('shopList').hidden);
  const manage = $('manageShops');
  const dialog = $('shopDialog');
  const shopRows = $('shopRows');
  const feedback = $('shopFeedback');
  assert(!manage.disabled);
  manage.click();
  assert(dialog.open && !$('emptyShops').hidden);
  assert.equal(shopRows.children.length, 0);
  dialog.close();
  assert.equal(rows.length, 0);
  assert.equal(store.project, undefined);
  assert.equal($('rows').children.length, 0);
  assert.match($('emptyList').textContent, /导入 XML/);
  assert($('export').disabled && $('selectAll').disabled && !$('load').disabled);
  rows = [pendingPart('2780', '11', 204)];
  draw();
  assert.equal(shopHost, '');
  assert.equal($('shopUrl').value, '');
  assert.equal(searchURL('2780'), '');
  assert(!catalogKey && $('openCatalog').disabled && $('lookup').disabled);
  assert(!$('rows').children[0].children[0].children.some((x) => x.tag === 'a'));
  await apply(link);
  assert.equal(store.project.shopHost, host);
  assert.equal(store.savedShops.length, 1);
  assert.equal($('shopList').children[0].textContent, root);
  assert(!('' in store.project.shopDrafts));
  assert(!$('lookup').disabled);
  await init();
  assert.equal(shopHost, host);
  assert.equal($('shopUrl').value, root);
  assert(!$('lookup').disabled);
  assert.equal($('shopHint').textContent, '');
  await apply(link);
  assert.match($('shopHint').textContent, /当前已使用/);
  assert.equal(store.savedShops.length, 1);
  for (const url of [
    link,
    root,
    host,
    host.toUpperCase() + '/search.htm?keyword=2780',
    'http://' + host,
    '//' + host,
    'https://shop.taobao.com/shop/view_shop.htm?shop_id=987654321',
  ]) {
    assert.equal(shopFromLink(url), host);
  }
  const bad = [
    '',
    'https://shop100000001.world.taobao.com/',
    'https://item.taobao.com/item.htm?id=12345678',
    'https://' + host + '.example.org/',
    'https://name@' + host,
    'https://' + host + ':9443',
    'https://www.taobao.com',
    'javascript:alert(1)',
    'https://shop.taobao.com/shop/view_shop.htm?shop_id=12&shop_id=13',
  ];
  const product = {
    title: '2780 摩擦销',
    shop: true,
    groups: [[{ label: '黑色 1个', off: false }]],
  };
  const part = pendingPart('2780', '11', 204);
  assignProduct(part, '100000000001', product);
  part.manualUnits = 7;
  part.status = '已确认';
  const locked = ['已加购', '待核账', '自备', '缺件'].map((status, i) => ({
    ...part,
    p: String(3000 + i),
    id: String(200000 + i),
    status,
  }));
  store[oldKey] = [{ ...product, p: '2780', id: part.id, at: 1 }];
  store.project = {
    name: 'test',
    version: '0.9.7',
    rows: [part, ...locked],
    shopHost: 'shop100000001.world.taobao.com',
    batch: { selected: ['2780/11'] },
  };
  await init();
  assert.equal(shopHost, original);
  assert.equal(catalog.length, 1);
  assert.equal($('shopUrl').value, oldRoot);
  assert(!$('add').disabled);
  assert.equal($('shopHint').textContent, '');
  pending = { mode: 'add', keys: ['2780/11'], index: 0 };
  draw();
  assert($('shopUrl').disabled && $('applyShop').disabled && !$('resumeBatch').disabled);
  assert($('showShops').disabled && $('clearShops').disabled && manage.disabled);
  assert.equal(pending.index, 0);
  assert.equal(rows[0].manualUnits, 7);
  pending = null;
  draw();
  assert(!$('add').disabled);
  const before = JSON.stringify(store.project);
  for (const url of bad) {
    await apply(url);
    assert.match($('shopHint').textContent, /请输入普通淘宝店铺链接/);
  }
  assert.equal(JSON.stringify(store.project), before);
  pending = { mode: 'read', keys: ['2780/11'], index: 0 };
  draw();
  assert($('applyShop').disabled);
  await apply(link);
  assert.equal(shopHost, original);
  pending = null;
  draw();
  store.fail = true;
  await apply(link);
  assert.match($('shopHint').textContent, /失败/);
  assert.equal(shopHost, original);
  assert.equal(catalog.length, 1);
  assert.equal(JSON.stringify(store.project), before);
  assert(!busy);
  store.fail = false;
  worker = 42;
  lastPreview = rows[0];
  await apply(link);
  assert.equal(shopHost, host);
  assert.equal(store.project.shopHost, host);
  assert.equal($('shopUrl').value, root);
  assert.equal(worker, null);
  assert.equal(lastPreview, null);
  assert.equal($('activeShop').textContent, host);
  assert(document.title.startsWith('积木选件 · BrickCart') && document.title.endsWith(host));
  assert(!JSON.stringify(store.project).includes('spm'));
  assert.equal(catalog.length, 0);
  assert.equal(catalogKey, 'catalog:987654321');
  assert.equal(rows[0].status, '待查');
  assert(!rows[0].id);
  assert($('add').disabled);
  assert.equal(
    rows
      .slice(1)
      .map((r) => r.status)
      .join(','),
    '已加购,待核账,自备,缺件'
  );
  assert(rows.slice(1).every((r) => r.sourceShop === original && fixed(r)));
  assert.equal(selected.size, 1);
  assert.equal(rows[0].n, 204);
  assert.equal(searchURL('2780'), root + 'search.htm?keyword=2780');
  assert.equal(
    $('rows').children[0].children[0].children.find((x) => x.tag === 'a').href,
    searchURL('2780')
  );
  assert(destinationOK(searchURL('2780'), searchURL('2780') + '&page=1'));
  assert(!destinationOK(searchURL('2780'), searchURL('2780').replace(host, original)));
  assert(!destinationOK(searchURL('2780'), searchURL('2780') + '&keyword=3030'));
  await init();
  assert.equal(shopHost, host);
  assert.equal(catalog.length, 0);
  const id = '12345678';
  const seller = {
    href: oldRoot,
    closest: () => null,
    getClientRects: () => [1],
    innerText: '积木示例店',
  };
  links.push(seller);
  assert(!(await send('read', { id })).shop);
  assert.equal(requests.at(-1)[1].shopHost, host);
  assert(!('shopName' in requests.at(-1)[1]));
  await assert.rejects(
    send('prepare', { id, shop: false, title: document.title, pick: ['黑色 1个'] }),
    /店铺标识/
  );
  seller.href = root;
  seller.innerText = '新店';
  assert((await send('read', { id, opened: true })).shop);
  seller.href = 'https://shop.taobao.com/shop/view_shop.htm?shop_id=987654321';
  assert((await send('read', { id })).shop);
  seller.getClientRects = () => [];
  assert(!(await send('read', { id })).shop);
  seller.getClientRects = () => [1];
  seller.closest = () => ({});
  assert(!(await send('read', { id })).shop);
  location.href = searchURL('2780').replace(host, original);
  await assert.rejects(send('list', { p: '2780' }), /店铺或搜索条件/);
  location.href = searchURL('2780');
  document.body.innerText = '没有找到相关宝贝';
  assert((await send('list', { p: '2780' })).info.noResults);
  chrome.tabs = {
    query: async (q) => {
      assert(q.url.includes(root + 'search.htm*'));
      return [{ id: 21, url: location.href }];
    },
  };
  assert.equal((await openedPage(rows[0])).tab.id, 21);
  assignProduct(rows[0], id, product);
  await rememberProduct(rows[0], product);
  assert.equal(store[catalogKey][0].id, id);
  assert.equal(store[oldKey][0].id, part.id);
  await apply(oldRoot);
  await init();
  assert.equal(shopHost, original);
  assert.equal(rows[0].status, '已确认');
  assert.equal(units(rows[0]), 7);
  assert.equal(catalog[0].id, part.id);
  assert.equal(rows[0].id, part.id);
  assert(!$('add').disabled);
  await apply(link);
  assert.equal(rows[0].id, id);
  assert.equal(rows[0].status, '待确认');
  assert.equal(catalog[0].id, id);
  assert.equal(shopHost, host);
  rows[0].status = '已加购';
  await apply(oldRoot);
  assert.equal(rows[0].id, id);
  assert.equal(rows[0].status, '已加购');
  assert($('add').disabled);
  // Use only synthetic tab titles and mock HTML. Never contact a store in offline tests.
  const list = $('shopList');
  const clear = $('clearShops');
  const input = $('shopUrl');
  assert.equal(list.children.length, 2);
  assert.equal(list.children[0].textContent, oldRoot);
  chrome.tabs.query = async () => [
    { url: root, title: '首页-其他店-淘宝网' },
    { url: oldRoot + 'index.htm', title: '首页-积木小店-淘宝网' },
  ];
  await apply(oldRoot);
  await settle();
  await init();
  assert.equal(list.children[0].textContent, '积木小店 - ' + oldRoot);
  assert.equal(store.savedShops.length, 2);
  const keyDown = (key) =>
    $('shopPicker').onkeydown({ key, target: document.activeElement, preventDefault() {} });
  input.focus();
  keyDown('ArrowDown');
  assert(!list.hidden);
  assert.equal(document.activeElement, list.children[0]);
  keyDown('ArrowUp');
  assert.equal(document.activeElement, list.children[1]);
  keyDown('Escape');
  assert(list.hidden);
  assert.equal(document.activeElement, input);
  input.click();
  assert(!list.hidden);
  $('shopPicker').onfocusout({ relatedTarget: null });
  assert(list.hidden);
  $('showShops').click();
  assert(!list.hidden);
  list.children[1].click();
  assert(list.hidden);
  assert.equal(input.value, root);
  assert.equal(shopHost, original);
  chrome.tabs.query = async () => [];
  const page = (url, title) => ({
    url,
    ok: true,
    headers: { get: () => '' },
    arrayBuffer: async () => new TextEncoder().encode('<title>' + title + '</title>').buffer,
  });
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, root);
    assert.equal(opts.credentials, 'omit');
    return page(url, '首页 - 方块 &amp; 零件 - 淘宝网');
  };
  await $('applyShop').click();
  await settle();
  assert.equal(shopHost, host);
  assert.equal(list.children[0].textContent, '方块 & 零件 - ' + root);
  assert.equal(list.children[1].textContent, '积木小店 - ' + oldRoot);
  assert(!JSON.stringify(store.savedShops).includes('spm'));
  for (const title of ['淘宝网', '淘宝网 - 淘！我喜欢', '安全验证', '亲，请登录', '首页-淘宝网']) {
    assert.equal(shopNameFromTitle(title), '');
  }
  globalThis.fetch = async () => page(oldRoot, '其他店 - 淘宝网');
  assert.equal(await lookupShopName(host), '');
  await apply(link);
  await settle();
  assert.equal(store.savedShops[0].name, '方块 & 零件');
  const snapshot = JSON.stringify([store.project, store[catalogKey], store[oldKey]]);
  manage.click();
  assert(dialog.open && !$('clearShops').disabled);
  assert.equal(shopRows.children.length, 2);
  assert.equal(shopRows.children[0].querySelector('input').value, '方块 & 零件');
  globalThis.confirm = () => false;
  await clear.click();
  assert.equal(list.children.length, 2);
  globalThis.confirm = () => true;
  store.fail = true;
  await clear.click();
  store.fail = false;
  assert.equal(list.children.length, 2);
  assert.match(feedback.textContent, /失败/);
  assert.equal(shopRows.children.length, 2);
  dialog.close();
  let finish;
  globalThis.fetch = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await apply(root);
  await settle();
  manage.click();
  await clear.click();
  assert.equal(shopRows.children.length, 0);
  assert(!$('emptyShops').hidden && clear.disabled && !manage.disabled);
  dialog.close();
  finish(page(root, '迟到的店名 - 淘宝网'));
  await settle();
  await init();
  assert.equal(store.savedShops.length, 0);
  assert.equal(list.children.length, 0);
  assert(clear.disabled && $('showShops').disabled);
  assert.equal(shopHost, host);
  assert.equal(input.value, root);
  assert.equal(JSON.stringify([store.project, store[catalogKey], store[oldKey]]), snapshot);
  globalThis.fetch = async () => {
    throw Error('offline');
  };
  await apply(root);
  await settle();
  assert.equal(list.children.length, 1);
  assert.equal(list.children[0].textContent, root);
  assert.equal(JSON.stringify([store.project, store[catalogKey], store[oldKey]]), snapshot);

  // 手动命名、重新加载与重新应用。未取到店名时也能保存，自动取名不能覆盖手动名称。
  const editor = (index) => {
    const row = shopRows.children[index];
    const field = row.querySelector('input');
    const action = (label) => row.children.find((node) => node.textContent === label);
    return {
      field,
      edit(value) {
        field.value = value;
        field.oninput();
      },
      save: action('保存'),
      remove: action('移除'),
    };
  };
  manage.click();
  const unnamed = editor(0);
  assert.equal(unnamed.field.value, '');
  assert(unnamed.save.disabled);
  unnamed.edit('  我的积木店  ');
  assert(!unnamed.save.disabled);
  await unnamed.field.onkeydown({ key: 'Enter', isComposing: true });
  assert.equal(list.children[0].textContent, root);
  store.fail = true;
  await unnamed.save.click();
  store.fail = false;
  assert.match(feedback.textContent, /失败/);
  assert.equal(list.children[0].textContent, root);
  assert.equal(unnamed.field.value, '  我的积木店  ');
  await unnamed.save.click();
  assert(unnamed.save.disabled);
  assert.equal(list.children[0].textContent, '我的积木店 - ' + root);
  dialog.close();
  await init();
  globalThis.fetch = async (url) => page(url, '首页 - 自动名称 - 淘宝网');
  await apply(root);
  await settle();
  assert.equal(list.children[0].textContent, '我的积木店 - ' + root);
  manage.click();
  const renamed = editor(0);
  assert.equal(renamed.field.value, '我的积木店');
  renamed.edit('  ');
  await renamed.save.click();
  assert.equal(list.children[0].textContent, root);
  dialog.close();

  // 自动取名晚于打开弹窗时，不能丢弃已输入的内容。
  globalThis.fetch = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await apply(root);
  await settle();
  manage.click();
  const editing = editor(0);
  editing.edit('输入中的店名');
  finish(page(root, '首页 - 自动名称 - 淘宝网'));
  await settle();
  assert.equal(editing.field.value, '输入中的店名');
  assert.equal(list.children[0].textContent, '自动名称 - ' + root);
  dialog.close();
  await apply(root);
  await settle();
  manage.click();
  const manual = editor(0);
  manual.edit('手动名称');
  await manual.field.onkeydown({ key: 'Enter', preventDefault() {} });
  finish(page(root, '首页 - 迟到的店名 - 淘宝网'));
  await settle();
  assert.equal(store.savedShops[0].name, '手动名称');
  assert.equal(list.children[0].textContent, '手动名称 - ' + root);
  dialog.close();
  assert.equal(JSON.stringify([store.project, store[catalogKey], store[oldKey]]), snapshot);

  // 只移除列表记录。未保存的输入、已应用店铺、商品库、清单与输入框里的待应用网址保持不变。
  await apply(oldRoot);
  await settle();
  const beforeRemove = JSON.stringify([
    store.project,
    store[catalogKey],
    store['catalog:987654321'],
  ]);
  input.value = root;
  manage.click();
  const current = editor(0);
  const other = editor(1);
  other.edit('另一家店');
  globalThis.confirm = () => false;
  await current.remove.click();
  assert.equal(store.savedShops.length, 2);
  globalThis.confirm = () => true;
  store.fail = true;
  await current.remove.click();
  store.fail = false;
  assert.equal(shopRows.children.length, 2);
  assert.match(feedback.textContent, /失败/);
  await current.remove.click();
  finish(page(oldRoot, '首页 - 已移除的店名 - 淘宝网'));
  await settle();
  assert.equal(shopRows.children.length, 1);
  assert.equal(editor(0).field.value, '另一家店');
  assert.equal(store.savedShops.length, 1);
  assert.equal(store.savedShops[0].host, host);
  assert.equal(list.children.length, 1);
  assert.equal(shopHost, original);
  assert.equal(input.value, root);
  await other.save.click();
  assert.equal(list.children[0].textContent, '另一家店 - ' + root);
  await other.remove.click();
  assert(clear.disabled && $('showShops').disabled && !$('emptyShops').hidden);
  assert.equal(shopRows.children.length, 0);
  dialog.close();
  await init();
  assert.equal(list.children.length, 0);
  assert.equal(shopHost, original);
  assert.equal(
    JSON.stringify([store.project, store[catalogKey], store['catalog:987654321']]),
    beforeRemove
  );
}

vm.runInContext(`(${testShopHistory})()`, ctx)
  .then(() => {
    assert.equal(permissionCalls, 0);
    console.log(
      'PASS shop switching, catalog isolation, seller checks, picker, manual names, late lookups, removal, clearing and failed writes'
    );
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
