const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const pin = JSON.parse(fs.readFileSync('tests/fixtures/pin.json', 'utf8'));
const title = '国产积木 2780 摩擦销';
const card = (id, label = title) => ({
  innerText: label,
  href: 'https://item.taobao.com/item.htm?id=' + id,
  getClientRects: () => [1],
  querySelector: () => null,
  getAttribute: () => null,
  closest: (s) => (s.includes('shop-item-card') ? {} : null),
});
const cards = [card(pin.item)];
const document = {
  title: '店铺',
  body: { innerText: '积木示例店' },
  querySelectorAll: (s) => (s.startsWith('.shop-item-card') ? cards : []),
};
const context = vm.createContext({
  assert,
  document,
  URL,
  pin,
  title,
  card,
  cards,
  navigator: { locks: { request() {} } },
  location: new URL('https://shop100000001.taobao.com/search.htm?keyword=2780'),
  getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  setTimeout: queueMicrotask,
});
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testSingleSearch() {
  shopHost = 'shop100000001.taobao.com';
  const detail = { title, shop: true, groups: pin.options };
  let reads = 0;
  let snapshot = detail;
  save = async () => {};
  visit = async (url) => {
    location.href = url;
  };
  send = async (task, req) => {
    if (task === 'list') {
      const result = await pageTask(task, { ...req, shopHost });
      if (result.error) {
        throw Error(result.error);
      }
      return result;
    }
    assert.equal(task, 'read');
    assert.equal(location.href, itemURL(pin.item));
    reads++;
    return snapshot;
  };
  async function find(source = 'single') {
    const r = { p: pin.part, c: pin.color, n: 204, items: [] };
    await match(r, new Map(), '', source === 'lookup', source);
    return r;
  }
  const r = await find();
  assert.equal(reads, 1);
  assert.equal(r.status, '待确认');
  assert.equal(units(r), 204);
  assert.equal(r.groups.length, 1);
  assert.equal(colorCheck(r).key, 'check');
  for (const invalid of [{ shop: false }, { title: '国产积木 12780' }]) {
    snapshot = { ...detail, ...invalid };
    const pending = await find();
    assert.equal(pending.id, pin.item);
    assert.equal(pending.status, '待读规格');
    assert(!eligible('read', pending));
    assert(!eligible('find', pending));
    assert(!pending.groups.length);
    assert(!complete(pending));
    assert.match(pending.note, /核对/);
  }
  assert.equal(reads, 3);
  snapshot = detail;
  assert.equal((await find('find')).groups.length, 1);
  assert.equal(reads, 4);
  for (const invalid of [{ shop: false }, { title: '国产积木 12780' }]) {
    snapshot = { ...detail, ...invalid };
    const pending = await find('find');
    assert(!pending.groups.length);
    assert(!eligible('find', pending));
    assert.match(pending.note, /核对/);
  }
  snapshot = detail;
  const listed = await find('lookup');
  assert(!listed.groups.length);
  assert.equal(listed.status, '待读规格');
  for (const mode of ['find', 'read']) {
    assert(eligible(mode, listed));
    assert(!eligible(mode, { ...listed, items: [{ ...listed.items[0], inspectable: false }] }));
  }
  location.href = searchURL(pin.part);
  openedPage = async () => ({ tab: { id: 42 }, keyword: pin.part });
  const opened = await find('opened');
  assert.equal(opened.groups.length, 1);
  assert.equal(units(opened), 204);
  assert(!eligible('find', opened));
  document.body.innerText = '没有找到相关宝贝';
  assert(!(await find()).groups.length);
  assert(!(await find('find')).groups.length);
  document.body.innerText = '积木示例店';
  cards.push(card('999999999'));
  for (const source of ['single', 'lookup', 'find']) {
    const choice = await find(source);
    assert.equal(choice.status, '待选商品');
    assert(!choice.id);
    assert.equal(choice.items.length, 2);
    for (const mode of ['lookup', 'find', 'read', 'dry', 'add']) {
      assert(!eligible(mode, choice));
    }
  }
  cards.splice(1);
  cards[0].closest = () => null;
  assert(!(await find()).groups.length);
  assert(!(await find('find')).groups.length);
  cards[0].closest = () => ({});
  await assert.rejects(find(), /没有找到匹配编号/);
  cards[0] = card(pin.item, '国产积木18938+18939 56齿大旋转台（内光滑）');
  const turntable = { p: '18939c06', c: '86', n: 8, items: [] };
  await match(turntable, new Map(), '', false, 'single');
  assert(conflict(turntable));
  assert(!turntable.groups.length);
  await match(turntable, new Map(), '', false, 'find');
  assert(conflict(turntable));
  assert(!turntable.groups.length);
  assert.equal(reads, 7);
}

vm.runInContext(`(${testSingleSearch})()`, context)
  .then(() =>
    console.log(
      'PASS single search: missing boundaries, verified details, seller/title mismatch, batch, multiple matches and recommendations'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
