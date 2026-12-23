'use strict';

// Draw on a 128-unit grid. Transparent margins are wider on the store icon.
// The toolbar version has fewer details and uses nearly the whole canvas.
const { deflateSync } = require('node:zlib');
const { checksum } = require('./zip.cjs');

const sizes = [16, 32, 48, 128];
const frame = 0xff5000;
const basket = 0xff7215;
const rim = 0xe63d00;
const white = 0xffffff;

function box(x, y, halfWidth, halfHeight, radius) {
  const dx = Math.max(0, Math.abs(x) - halfWidth + radius);
  const dy = Math.max(0, Math.abs(y) - halfHeight + radius);
  return dx * dx + dy * dy <= radius * radius;
}

function brick(cx, cy, angle, face, light, shadow) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (x, y, small) => {
    const u = (x - cx) * cos + (y - cy) * sin;
    const v = (y - cy) * cos - (x - cx) * sin;
    const stud = Math.abs(u) - 9;
    if (box(u, v, 18, 12, 3)) {
      if (small) return face;
      if (v < -8) return light;
      return u > 13 || v > 8 ? shadow : face;
    }
    if (box(stud, v + 13, 5.5, 5, 1.8)) {
      return v < -15 ? light : face;
    }
    return null;
  };
}

const coral = brick(69, 36, 0.18, 0xff5043, 0xff8970, 0xda302a);
const gold = brick(55, 55, -0.22, 0xffb719, 0xffdf58, 0xea8007);
const blue = brick(90, 57, 0.25, 0x3289fc, 0x77d3ff, 0x1c5ad8);

function colorAt(x, y, small) {
  // The wheels, axle, handle and basket overlap the load.
  const wheel = Math.hypot(Math.abs(x - 72) - 19, y - 104);
  if (wheel < 8) return !small && wheel < 3.2 ? white : frame;
  if (box(x - 70, y - 91, 28, 3.5, 3.5)) return frame;
  if (box(x - 25, y - 39, 9, 4, 4)) return frame;
  if (y >= 39 && y <= 91 && Math.abs(x - 30 - (y - 39) * 0.3) < 4) return frame;

  const depth = y - 61;
  const width = 38 - depth * 0.29;
  if (box(x - 73, depth, 39, 3.5, 3.5)) return depth < -1.5 ? rim : frame;
  if (depth >= 0 && depth < 24 && Math.abs(x - 73) < width) {
    if (depth < 3 || depth > 20 || Math.abs(x - 73) > width - 3) return frame;
    const slot = Math.abs(x - 73);
    if (box(Math.min(slot, Math.abs(slot - 16)), depth - 11.5, 3.2, 5.3, 3.2)) return white;
    return depth > 17 ? frame : basket;
  }
  const load = gold(x, y, small) ?? blue(x, y, small) ?? coral(x, y, small);
  if (load != null) return load;
  return y >= 44 && y < 61 && x > 55 && x < 84 ? 0xda302a : null;
}

// Average subpixels in premultiplied alpha so edges stay clean on dark themes.
function raster(size) {
  const stride = 1 + size * 4;
  const rows = Buffer.alloc(stride * size);
  const samples = size <= 48 ? 8 : 4;
  const scale = (size >= 128 ? 128 : 102) / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let red = 0, green = 0, blue = 0, count = 0;
      for (let dy = 0; dy < samples; dy++) {
        for (let dx = 0; dx < samples; dx++) {
          const u = 64 + (x + (dx + 0.5) / samples - size / 2) * scale;
          const v = 64 + (y + (dy + 0.5) / samples - size / 2) * scale;
          const color = colorAt(u, v, size === 16);
          if (color == null) continue;
          red += color >> 16;
          green += (color >> 8) & 255;
          blue += color & 255;
          count++;
        }
      }
      if (!count) continue;
      const offset = y * stride + 1 + x * 4;
      rows[offset] = Math.round(red / count);
      rows[offset + 1] = Math.round(green / count);
      rows[offset + 2] = Math.round(blue / count);
      rows[offset + 3] = Math.round(255 * count / (samples * samples));
    }
  }
  return rows;
}

function chunk(kind, data) {
  const block = Buffer.alloc(data.length + 12);
  block.writeUInt32BE(data.length);
  block.write(kind, 4, 'ascii');
  data.copy(block, 8);
  block.writeUInt32BE(checksum(block.subarray(4, -4)), block.length - 4);
  return block;
}

function renderIcon(size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raster(size), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function iconFiles() {
  return sizes.map(size => ['icon' + size + '.png', renderIcon(size)]);
}

module.exports = { iconFiles, renderIcon, sizes };
