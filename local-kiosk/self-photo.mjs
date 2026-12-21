import dns from 'node:dns';
import https from 'node:https';
import { BlockList, isIPv4 } from 'node:net';

const maxBytes = 4_000_000;
const denied = new BlockList();
for (const cidr of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
]) {
  const [address, bits] = cidr.split('/');
  denied.addSubnet(address, Number(bits));
}
denied.addAddress('168.63.129.16'); // Azure fabric endpoint

// This is the socket's own lookup, not a preliminary check followed by a second
// resolution. Reject mixed private/public answers and keep the real TLS hostname.
function publicLookup(host, options, done) {
  dns.resolve4(host, (err, addresses) => {
    if (err || !addresses?.length || addresses.some(ip => !isIPv4(ip) || denied.check(ip))) {
      return done(new Error('PHOTO_UNAVAILABLE'));
    }
    done(null, addresses[0], 4);
  });
}

class PhotoError extends Error {}
function requireFormat(ok) {
  if (!ok) throw new PhotoError('PHOTO_FORMAT');
}

// Inspect the container before handing the compressed data to the tablet's
// decoder. Do not allocate pixel buffers on the server.
function jpeg(b) {
  requireFormat(b.readUInt16BE() === 0xffd8 && b.readUInt16BE(b.length-2) === 0xffd9);
  let dimensions;
  for (let i = 2; i+4 < b.length;) {
    requireFormat(b[i++] === 0xff);
    while (b[i] === 0xff) i++;
    const marker = b[i++];
    const length = b.readUInt16BE(i);
    requireFormat(length >= 2 && i+length <= b.length-2);
    if (marker === 0xda) {
      requireFormat(dimensions && length >= 8 && i+length < b.length-2);
      return dimensions;
    }
    if (marker >= 0xc0 && marker <= 0xc3) {
      requireFormat(!dimensions && length >= 11 && length === 8 + 3*b[i+7]);
      dimensions = [b.readUInt16BE(i+5), b.readUInt16BE(i+3)];
    }
    i += length;
  }
  throw new PhotoError('PHOTO_FORMAT');
}

function png(b) {
  requireFormat(b.toString('hex', 0, 8) === '89504e470d0a1a0a' && b.readUInt32BE(8) === 13);
  let data = false;
  for (let i = 8; i+12 <= b.length;) {
    const tag = b.toString('latin1', i+4, i+8);
    const size = b.readUInt32BE(i);
    requireFormat((tag === 'IHDR') === (i === 8) && tag !== 'acTL');
    if (tag === 'IDAT' && size) data = true;
    i += size+12;
    if (tag === 'IEND') {
      requireFormat(data && !size && i === b.length);
      return [b.readUInt32BE(16), b.readUInt32BE(20)];
    }
  }
  throw new PhotoError('PHOTO_FORMAT');
}

function webp(b) {
  requireFormat(b.toString('latin1',0,4) === 'RIFF' && b.readUInt32LE(4) === b.length-8 &&
    b.toString('latin1',8,12) === 'WEBP');
  let canvas, dimensions;
  for (let i = 12; i < b.length;) {
    const tag = b.toString('latin1',i,i+4);
    const size = b.readUInt32LE(i+4);
    i += 8;
    requireFormat(i+size+(size & 1) <= b.length && tag !== 'ANIM' && tag !== 'ANMF');
    if (tag === 'VP8X') {
      requireFormat(i === 20 && size === 10 && !(b[i] & 2));
      canvas = [b.readUIntLE(i+4,3)+1, b.readUIntLE(i+7,3)+1];
    } else if (tag === 'VP8 ') {
      requireFormat(!dimensions && size > 10 && b.readUIntBE(i+3,3) === 0x9d012a);
      dimensions = [b.readUInt16LE(i+6) & 0x3fff, b.readUInt16LE(i+8) & 0x3fff];
    } else if (tag === 'VP8L') {
      requireFormat(!dimensions && size > 5 && b[i] === 0x2f);
      const packed = b.readUInt32LE(i+1);
      dimensions = [(packed & 0x3fff)+1, ((packed >>> 14) & 0x3fff)+1];
    }
    i += size + (size & 1);
  }
  requireFormat(dimensions && (!canvas || canvas.every((v,i) => v === dimensions[i])));
  return dimensions;
}

const formats = new Map([['image/jpeg',jpeg], ['image/png',png], ['image/webp',webp]]);

// The caller verifies a short-lived ticket bound to the exact result URL.
export async function fetchPublicPhoto(link) {
  let response;
  try {
    if (typeof link !== 'string' || link.length > 8192) throw new PhotoError('PHOTO_UNAVAILABLE');
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        isIPv4(url.hostname) || !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(url.hostname)) {
      throw new PhotoError('PHOTO_UNAVAILABLE');
    }
    response = await new Promise((resolve, reject) => {
      https.get(url, {
        agent:false, family:4, lookup:publicLookup, signal:AbortSignal.timeout(10000),
        headers:{ accept:'image/jpeg, image/png, image/webp' },
      }, resolve).on('error', reject);
    });
    if (response.statusCode !== 200) throw new PhotoError('PHOTO_UNAVAILABLE');
    const type = response.headers['content-type']?.split(';')[0].trim().toLowerCase();
    requireFormat(formats.has(type) && (response.headers['content-encoding'] || 'identity') === 'identity');
    if (Number(response.headers['content-length']) > maxBytes) throw new PhotoError('PHOTO_SIZE');
    const chunks = [];
    let length = 0;
    for await (const chunk of response) {
      length += chunk.length;
      if (length > maxBytes) throw new PhotoError('PHOTO_SIZE');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    let width, height;
    try { [width, height] = formats.get(type)(bytes); }
    catch { throw new PhotoError('PHOTO_FORMAT'); }
    requireFormat(width && height);
    if (width > 8192 || height > 8192 || width*height > 16_777_216) throw new PhotoError('PHOTO_SIZE');
    return { bytes, type };
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError('PHOTO_UNAVAILABLE');
  } finally {
    response?.destroy();
  }
}
