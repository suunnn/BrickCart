const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const context = vm.createContext({ assert, navigator: { locks: { request() {} } } });
vm.runInContext(
  ['core', 'catalog', 'app'].map((k) => fs.readFileSync('src/' + k + '.js', 'utf8')).join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
function testColorAliases() {
  const product = {
    id: '123456789',
    title: '科技件 32316',
    shop: true,
    groups: [[{ label: '浅灰1个' }, { label: '深灰1个' }, { label: '黑色1个' }]],
  };
  for (const [color, name, gray, other] of [
    ['86', '浅蓝灰', '浅灰', '深灰'],
    ['85', '深蓝灰', '深灰', '浅灰'],
  ]) {
    const row = pendingPart('32316', color, 12);
    assert.equal(colorName(color), name);
    assignProduct(row, product.id, product);
    assert.equal(row.pick[0], gray + '1个');
    assert.equal(units(row), 12);
    assert.equal(colorCheck(row).key, 'match');
    assert.equal(colorCheck({ ...row, pick: [other + '色 1个'] }).key, 'conflict');
    assert.equal(colorCheck({ ...row, pick: ['灰色 1个'] }).key, 'check');
    for (const label of [
      gray,
      gray + ' 1个',
      gray + '色1个',
      gray + '色 10件装',
      name + '1个',
      '新' + gray,
    ]) {
      assert(matchesColor(label, color, row.p), label);
    }
    for (const label of [other, '灰', '灰色', '浅灰/深灰', '随机' + gray, gray + '混装']) {
      assert(!matchesColor(label, color, row.p), label);
    }
    const cached = { ...product, groups: [[{ label: '浅灰色1个' }, { label: '深灰色1个' }]] };
    assert(useCatalog(row, '', false, [cached]));
    assert.equal(row.pick[0], gray + '色1个');
    row.groups = [[{ label: gray + '1个' }, { label: gray + '色10个' }]];
    suggest(row);
    assert.equal(row.pick[0], '');
    assert.equal(row.pack, '');
    row.groups = [[{ label: gray + '1个', off: true }, { label: other + '1个' }]];
    suggest(row);
    assert.equal(row.pick[0], '');
  }
}

vm.runInContext(`(${testColorAliases})()`, context);
console.log(
  'PASS gray color aliases, SKU suggestions, cached labels, conflicts, multiple packs and unavailable options'
);
