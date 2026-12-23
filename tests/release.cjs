'use strict';
const assert = require('node:assert/strict');

const { checkedVersion } = require('../scripts/release.cjs');
const { createZip, verifyZip } = require('../scripts/zip.cjs');

assert.equal(checkedVersion('1.0.0', '1.0.0', 'v1.0.0'), '1.0.0');
for (const invalid of ['0.0.0', '01.2.3', '1.2', '1.2.65536', '1.0.0-beta']) {
  assert.throws(() => checkedVersion(invalid, invalid));
}
assert.throws(() => checkedVersion('1.0.0', '1.0.1'), /manifest/);
assert.throws(() => checkedVersion('1.0.0', '1.0.0', 'v0.9.7'), /发布标签/);

const files = new Map([
  ['LICENSE', Buffer.from('123456789')],
  ['index.html', Buffer.from('积木选件')],
]);
const zip = createZip(files);
assert.equal(zip.readUInt32LE(14), 0xcbf43926);
assert.deepEqual(createZip(files), zip);
assert.deepEqual(verifyZip(zip, files), files);
assert.throws(() => createZip(new Map([['../outside', Buffer.from('test')]])));
const corrupt = Buffer.from(zip);
corrupt[30 + 'LICENSE'.length] ^= 0x80;
assert.throws(() => verifyZip(corrupt, files));
assert.throws(() => verifyZip(zip.subarray(0, -1), files));
assert.throws(() => verifyZip(zip, new Map([['LICENSE', Buffer.from('123456789')]])));
console.log('PASS release tags, deterministic ZIP, UTF-8 contents and corruption checks');
