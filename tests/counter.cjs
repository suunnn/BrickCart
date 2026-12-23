const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const files = ['core.js', 'page.js', 'catalog.js', 'batch.js', 'app.js'].map((k) =>
  fs.readFileSync('src/' + k, 'utf8')
);
const el = (extra = {}) => ({
  value: '',
  append() {},
  replaceChildren() {},
  dataset: {},
  getClientRects: () => [1],
  closest: () => null,
  matches: () => false,
  querySelector: () => null,
  getAttribute: () => null,
  className: '',
  childElementCount: 0,
  contains: () => false,
  ...extra,
});
let els = {};
let document = {
  getElementById: (id) => (els[id] ??= el()),
  createElement: () => el(),
  body: { innerText: '' },
  title: '2780 摩擦销',
};
let testURL = 'https://item.taobao.com/item.htm?id=100000000001';
let location = new URL(testURL);
const zone = el();
const a = el();
const b = el();
function option(label, parent, on = false) {
  const opt = el({
    innerText: label,
    parentElement: parent,
    className: on ? 'valueItem--abc isSelected--foo' : 'valueItem--abc',
    click() {
      for (const peer of options.filter((e) => e.parentElement === parent)) {
        peer.className = 'valueItem--abc';
      }
      opt.className += ' isSelected--foo';
    },
  });
  return opt;
}
let options = [
  option('蓝色', a, true),
  option('黑色', a),
  option('5个装', b, true),
  option('10个装', b),
];
zone.querySelectorAll = () => options;
class HTMLInputElement {
  get value() {
    return this.v;
  }
  set value(t) {
    this.v = t;
  }
}
const input = Object.assign(new HTMLInputElement(), {
  getClientRects: () => [1],
  closest: () => null,
  getAttribute: () => null,
  innerText: '数量',
  className: 'count',
  focus() {},
  blur() {},
  dispatchEvent() {},
  value: '1',
});
let clicks = 0;
let showSuccess = true;
let btn = el({
  innerText: '加入购物车',
  textContent: '加入购物车',
  click() {
    clicks++;
    if (showSuccess) {
      document.body.innerText = '已加入购物车';
    }
  },
});
document.querySelectorAll = (s) =>
  s.startsWith('[class*="sku"')
    ? [zone]
    : s.startsWith('input')
      ? [input]
      : s.startsWith('button')
        ? [btn]
        : [];
let save = {};
let c = {
  document,
  location,
  HTMLInputElement,
  URL,
  Event,
  chrome: {
    storage: { local: { set: async (s) => (save = structuredClone(s)), get: async () => ({}) } },
  },
  navigator: { locks: { request: () => {} } },
  getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  setTimeout: (f) => queueMicrotask(f),
  confirm: () => true,
  assert,
  options,
  input,
  btn,
  console,
};
vm.createContext(c);
vm.runInContext(files.join('\n'), c);
const info = JSON.parse(fs.readFileSync('tests/fixtures/pin.json', 'utf8'));
assert.equal(info.options[0].length, 1);
const wrap = el({
  className: info.classes.find((x) => x.includes('skuValueWrap--')),
  querySelectorAll: () => [option2780],
});
const option2780 = el({
  className: info.classes.find((x) => x.includes('valueItem--')),
  innerText: info.options[0][0].label,
  closest: (s) => (s.includes('skuValueWrap') ? wrap : null),
  click() {
    throw Error('Do not click an already selected option');
  },
});
document.title = '国产积木小颗粒科技零件4459配件散件1X2摩擦销紧栓2780MOC补件 已售 6000+';
document.querySelectorAll = (s) =>
  s.startsWith('[class*="General')
    ? [wrap]
    : s.startsWith('[class*="countWrapper')
      ? [input]
      : s.startsWith('button')
        ? [btn]
        : s === 'a[href]'
          ? [
              {
                href: 'https://shop100000001.taobao.com/category.htm',
                closest: () => null,
                getClientRects: () => [1],
              },
            ]
          : [];
Object.assign(c, { info, option2780 });
let steps = 0;
let edits = 0;
let selected = false;
const btnStep = el({
  innerText: '+',
  click() {
    steps++;
  },
});
const parent = el({ querySelectorAll: () => [btnStep] });
input.closest = (s) => (s.includes('countWrapper') ? parent : null);
input.focus = () => {
  document.activeElement = input;
};
input.select = () => {
  selected = true;
};
document.execCommand = (cmd, ui, value) => {
  assert.equal(cmd, 'insertText');
  assert(selected);
  selected = false;
  input.value = value;
  edits++;
  return true;
};
input.dispatchEvent = (event) => {
  if (event.type === 'input') {
    edits++;
  }
};
(async () => {
  const request = {
    shopHost: 'shop100000001.taobao.com',
    id: info.item,
    pick: ['摩擦销-紧栓1个'],
    title: document.title,
    shop: true,
    qty: 204,
    previewOnly: true,
    runId: 'job',
  };
  const run = async (qty = 204) => {
    c.args = { ...request, qty };
    edits = 0;
    const res = await vm.runInContext("pageTask('prepare',args)", c);
    assert.equal(steps, 0);
    assert.equal(clicks, 0);
    assert.equal(res.trace.steps, 0);
    return res;
  };
  let res = await run();
  assert(res.ready);
  assert.equal(res.observed, '204');
  assert.equal(edits, 1);
  assert.deepEqual([...res.trace.checks], ['204', '204']);
  assert.equal(res.trace.method, 'insertText');
  res = await run();
  assert(res.ready);
  assert.equal(edits, 0);
  res = await run(3);
  assert.equal(res.observed, '3');
  assert.equal(edits, 1);
  res = await run(800);
  assert.equal(res.observed, '800');
  assert.equal(edits, 1);
  input.value = '1';
  input.blur = () => {
    input.value = '1';
  };
  res = await run();
  assert.match(res.error, /未生效/);
  assert.equal(res.observed, '1');
  assert.equal(edits, 1);
  input.blur = () => {
    input.value = '1';
    document.body.innerText = '不能再加了，前往下单页可继续增加购买数量';
  };
  res = await run();
  assert.match(res.error, /淘宝提示数量受限/);
  assert.equal(res.observed, '1');
  assert.equal(edits, 1);
  document.body.innerText = '';
  input.blur = () => {
    input.value = '99';
  };
  res = await run();
  assert(res.error);
  assert.equal(res.observed, '99');
  assert.equal(edits, 1);
  input.value = '1';
  input.blur = () => {};
  input.max = '30';
  res = await run();
  assert.match(res.error, /页面限制/);
  assert.equal(edits, 0);
  input.max = '';
  input.readOnly = true;
  res = await run();
  assert.match(res.error, /只读/);
  assert.equal(edits, 0);
  input.readOnly = false;
  input.focus = () => {
    document.activeElement = null;
  };
  res = await run();
  assert.match(res.error, /失去焦点/);
  assert.equal(edits, 0);
  input.focus = () => {
    document.activeElement = input;
  };
  c.setTimeout = (fn, ms) => {
    if (ms === 100) {
      c.__brickCartCancel = 'job';
    }
    queueMicrotask(fn);
  };
  res = await run();
  assert.match(res.error, /停止/);
  assert.equal(edits, 0);
  delete c.__brickCartCancel;
  c.setTimeout = (fn, ms) => {
    if (ms === 1000) {
      input.value = '1';
    }
    queueMicrotask(fn);
  };
  res = await run();
  assert(res.error);
  assert.equal(res.observed, '1');
  assert.equal(edits, 1);
  c.setTimeout = queueMicrotask;
  document.execCommand = () => false;
  res = await run();
  assert(res.ready);
  assert.equal(res.trace.method, 'input');
  assert.equal(edits, 1);
  console.log(
    'PASS direct count entry, decrease, 800 units, limits, read-only, stop, resets, zero stepper and cart clicks'
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
