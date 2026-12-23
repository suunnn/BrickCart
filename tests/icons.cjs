'use strict';

const assert = require('node:assert/strict');
const { inflateSync } = require('node:zlib');
const { iconFiles } = require('../scripts/icons.cjs');
const manifest = require('../src/manifest.json');

assert.deepEqual(Object.keys(manifest.icons), ['16', '32', '48', '128']);
assert.deepEqual(manifest.icons, manifest.action.default_icon);
const icons = new Map(iconFiles());
for (const [key, file] of Object.entries(manifest.icons)) {
  const size = Number(key);
  const bytes = icons.get(file);
  assert(bytes, 'Missing ' + file);
  assert.equal(bytes.readUInt32BE(16), size);
  assert.equal(bytes.readUInt32BE(20), size);
  assert.equal(bytes.toString('ascii', 37, 41), 'IDAT');
  const pixels = inflateSync(bytes.subarray(41, 41 + bytes.readUInt32BE(33)));
  const stride = 1 + size * 4;
  assert.equal(pixels.length, stride * size);
  let opaque = 0;
  for (let y = 0; y < size; y++) {
    assert.equal(pixels[y * stride], 0);
    for (let x = 0; x < size; x++) {
      const alpha = pixels[y * stride + x * 4 + 4];
      if (size === 128 && (x < 16 || y < 16 || x >= 112 || y >= 112)) {
        assert.equal(alpha, 0, 'Keep the store icon margin transparent');
      }
      if (alpha === 255) opaque++;
    }
  }
  assert(opaque > size * size / 5, 'Icon should be visible at ' + key + 'px');
}
console.log('PASS extension and toolbar icon sizes, alpha, store padding and PNG decoding');
