// Executed on a fresh extraction of the actual release ZIP, without a browser or network.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { resolveObjectURL } = require('node:buffer');
const { DOMParser } = require('./fixture-xml.cjs');

const root = process.argv[2];
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.icons, manifest.action.default_icon);
for (const size of [16, 32, 48, 128]) {
  const file = manifest.icons[size];
  assert.equal(file, `icon${size}.png`);
  const bytes = fs.readFileSync(path.join(root, file));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16), size);
  assert.equal(bytes.readUInt32BE(20), size);
  assert.equal(bytes[25], 6, 'Expected an RGBA icon');
}
assert.deepEqual(manifest.permissions, ['storage', 'scripting']);
assert.deepEqual(manifest.host_permissions, ['https://*.taobao.com/*']);
const panel = read('index.html');
const manual = read('manual.html');
for (const page of [panel, manual]) {
  for (const [, ref] of page.matchAll(/(?:href|src)="([^"#]+)"/g)) {
    assert(fs.readdirSync(root).includes(ref), 'Missing local asset ' + ref);
  }
}
assert.match(panel, /href="manual.html"/);
assert.match(manual, /id="states"/);
assert.doesNotMatch(panel, /id="probe"|id="devState"/);
const ids = new Set([...panel.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const controls = {};
let download;

function element(tag) {
  return {
    value: '',
    dataset: {},
    children: [],
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren() {
      this.children = [];
    },
    click() {
      if (tag === 'a') {
        download = resolveObjectURL(this.href);
      }
    },
  };
}

function get(id) {
  assert(ids.has(id), 'Unknown panel element ' + id);
  return (controls[id] ??= element());
}

function findCheckbox(parent, label) {
  for (const child of parent.children) {
    if (child.type === 'checkbox' && child.ariaLabel === label) {
      return child;
    }
    if (child.children) {
      const match = findCheckbox(child, label);
      if (match) {
        return match;
      }
    }
  }
  return null;
}

let click;
let opened;
const chrome = {
  runtime: { getManifest: () => manifest, getURL: (file) => 'chrome-extension://test/' + file },
  action: {
    onClicked: {
      addListener: (fn) => {
        click = fn;
      },
    },
  },
  tabs: {
    query: async () => [],
    create: async ({ url }) => {
      opened = url;
    },
  },
  storage: { local: { get: async () => ({}), set: async () => {} } },
};

// 用发行包内的脚本复核 README 的示例数据和 CSV 内容。此处没有浏览器或淘宝连接。
async function checkExampleExport() {
  const example = path.join(__dirname, '../docs/example.xml');
  const file = { name: 'example.xml', text: () => fs.promises.readFile(example, 'utf8') };
  await get('file').onchange({ target: { files: [file] } });
  assert.equal(get('name').textContent, file.name);
  assert.match(get('stats').textContent, /3 条.*22 件/);
  assert.equal(get('rows').children.length, 3);
  assert.equal(get('export').textContent, '导出 CSV（3 条）');

  get('filter').value = '2780';
  get('filter').oninput();
  assert.equal(get('rows').children.length, 2);
  assert.equal(get('export').textContent, '导出 CSV（2 条）');
  const [header, black, blue, ...extra] = await exportLines();
  assert.match(header, /^"编号","色号","颜色","需求",/);
  assert.match(black, /^"2780","11","黑色","12",/);
  assert.match(blue, /^"2780","7","蓝色","4",/);
  assert.equal(extra.length, 0);

  const checkbox = findCheckbox(get('rows'), '选择 2780 · 黑色 11');
  assert(checkbox && !checkbox.disabled);
  checkbox.checked = true;
  await checkbox.onchange();
  assert.equal(get('export').textContent, '导出勾选项 CSV（1 条）');
  assert.deepEqual(await exportLines(), [header, black]);
}

async function exportLines() {
  download = null;
  assert.equal(get('export').disabled, false);
  get('export').onclick();
  assert.equal(download?.type, 'text/csv');
  return (await download.text()).split('\r\n');
}

async function smoke() {
  vm.runInNewContext(read(manifest.background.service_worker), { chrome });
  await click();
  assert.equal(opened, chrome.runtime.getURL('index.html'));
  const context = vm.createContext({
    chrome,
    URL,
    Blob,
    DOMParser,
    setTimeout: queueMicrotask,
    document: { getElementById: get, createElement: element },
    navigator: {
      locks: {
        request: (_name, _opts, fn) => {
          void fn({});
        },
      },
    },
  });
  for (const [, src] of panel.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    vm.runInContext(read(src), context, { filename: src });
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(get('msg').textContent, undefined);
  assert.equal(get('extensionVersion').textContent, manifest.version);
  assert.equal(get('emptyList').hidden, false);
  assert.equal(get('export').disabled, true);
  assert.equal(get('add').disabled, true);
  for (const id of [
    'load',
    'openCatalog',
    'applyShop',
    'manageShops',
    'clearShops',
    'match',
    'batchConfirm',
    'add',
    'export',
  ]) {
    assert.equal(typeof get(id).onclick, 'function', id);
  }
  assert.equal(get('manageShops').disabled, false);
  const dialog = get('shopDialog');
  dialog.showModal = () => {
    dialog.open = true;
  };
  get('manageShops').onclick();
  assert(dialog.open && !get('emptyShops').hidden && get('clearShops').disabled);
  const manager = panel.match(/<dialog id="shopDialog"[^>]*>([\s\S]*?)<\/dialog>/)[1];
  assert.match(manager, /id="clearShops"/);
  dialog.open = false;
  await checkExampleExport();
  console.log('PASS release ZIP, local assets, extension action, empty panel and shop manager');
  console.log(
    'PASS release example XML (3 rows, 22 pieces), filtered CSV (2 rows) and selected CSV (1 row)'
  );
}
smoke().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
