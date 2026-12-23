'use strict';

// ZIP32 for the small, flat set of release files. No paths, data descriptors or ZIP64.
const {deflateRawSync,inflateRawSync,crc32}=require('node:zlib');
const assert=require('node:assert/strict');

// Older Node 18/20 builds do not expose zlib.crc32.
function checksum(data){
  if(crc32)return crc32(data);
  let crc=0xffffffff;
  for(const byte of data){
    crc^=byte;
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return (~crc)>>>0;
}

function createZip(files){
  const body=[],directory=[];
  let offset=0;
  for(const [name,data] of files){
    assert(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name),'Expected a flat ASCII filename');
    const filename=Buffer.from(name);
    const compressed=deflateRawSync(data,{level:9});
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50,0);
    local.writeUInt16LE(20,4); // ZIP 2.0
    local.writeUInt16LE(8,8);  // DEFLATE
    local.writeUInt16LE(33,12); // DOS date 1980-01-01, time 00:00
    local.writeUInt32LE(checksum(data),14);
    local.writeUInt32LE(compressed.length,18);
    local.writeUInt32LE(data.length,22);
    local.writeUInt16LE(filename.length,26);
    body.push(local,filename,compressed);

    const central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50,0);
    central.writeUInt16LE(0x0314,4); // Unix, ZIP 2.0
    local.copy(central,6,4,30);
    central.writeUInt32LE(0o100644*65536,38);
    central.writeUInt32LE(offset,42);
    directory.push(central,filename);
    offset+=local.length+filename.length+compressed.length;
  }
  const index=Buffer.concat(directory);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);
  end.writeUInt16LE(files.size,8);
  end.writeUInt16LE(files.size,10);
  end.writeUInt32LE(index.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...body,index,end]);
}

// Check the archive against the allowlist before passing its actual contents to the smoke test.
function verifyZip(zip,files){
  const end=zip.length-22;
  assert.equal(zip.readUInt32LE(end),0x06054b50);
  assert.equal(zip.readUInt16LE(end+8),files.size);
  assert.equal(zip.readUInt16LE(end+10),files.size);
  let index=zip.readUInt32LE(end+16),offset=0;
  const indexStart=index;
  assert.equal(index+zip.readUInt32LE(end+12),end);
  const verified=new Map();
  for(const [name,expected] of files){
    assert.equal(zip.readUInt32LE(index),0x02014b50);
    assert.equal(zip.readUInt32LE(index+42),offset);
    assert.equal(zip.readUInt32LE(offset),0x04034b50);
    assert.equal(zip.readUInt16LE(offset+8),8);
    assert(zip.subarray(index+6,index+32).equals(zip.subarray(offset+4,offset+30)));
    const length=zip.readUInt16LE(index+28);
    assert.equal(zip.toString('utf8',index+46,index+46+length),name);
    assert.equal(zip.toString('utf8',offset+30,offset+30+length),name);
    const start=offset+30+length;
    offset=start+zip.readUInt32LE(index+20);
    const data=inflateRawSync(zip.subarray(start,offset),{maxOutputLength:expected.length});
    assert.equal(zip.readUInt32LE(index+24),data.length);
    assert.equal(zip.readUInt32LE(index+16),checksum(data));
    assert(data.equals(expected),'ZIP content mismatch: '+name);
    verified.set(name,data);
    index+=46+length;
  }
  assert.equal(offset,indexStart);
  assert.equal(index,end);
  return verified;
}

module.exports = { createZip, verifyZip, checksum };
