const fs = require('node:fs');
const assert = require('node:assert/strict');

const panel = fs.readFileSync('src/index.html', 'utf8');
const intro = panel.match(/<section class="intro">([\s\S]*?)<\/section>/)[1];
assert.doesNotMatch(intro, /<(?:details|p|br)\b/);
const header = panel.match(/<header>([\s\S]*?)<\/header>/)[1];
assert.match(
  header,
  /<a\s+[^>]*href="manual\.html"\s+target="_blank"\s+rel="noopener"[^>]*>\s*功能手册\s*<\/a>/
);
const manual = fs.readFileSync('src/manual.html', 'utf8');
assert.doesNotMatch(manual, /<script\b/);
const sections = [...manual.matchAll(/<section id="([^"]+)">/g)].map((m) => m[1]);
const links = [...manual.match(/<nav[^>]*>([\s\S]*?)<\/nav>/)[1].matchAll(/href="#([^"]+)"/g)].map(
  (m) => m[1]
);
assert.deepEqual(links, sections);
const ids = [...manual.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
assert.equal(new Set(ids).size, ids.length);
for (const [, id] of manual.matchAll(/href="#([^"]+)"/g)) {
  assert(ids.includes(id), id);
}
for (const [, file] of manual.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) {
  assert(fs.existsSync('src/' + file));
}
const states = panel.match(/<select id="status">([\s\S]+?)<\/select>/)[1];
const definitions = manual.replace(/<\/dt>\s*<dd>/g, '</dt><dd>');
for (const [, status] of states.matchAll(/<option>([^<]+)<\/option>/g)) {
  assert(definitions.includes('>' + status + '</dt><dd>'), status);
}
for (const [, label] of panel.matchAll(/<button[^>]*>([^<]+)<\/button>/g)) {
  const action = label.trim().replace('（0 条）', '');
  assert(manual.includes(action), action);
}
for (const action of [
  '解除匹配',
  '确认解除',
  '读取已开页',
  '贴链接',
  '已核实加购',
  '重新处理',
  '手动确认',
  '移除',
  '规格',
  '诊断',
]) {
  assert(manual.includes(action), action);
}
console.log('PASS prominent manual link, section anchors, status definitions and button coverage');
