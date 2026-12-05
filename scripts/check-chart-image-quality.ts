/** Real upload pipeline in an isolated temporary directory, with exact decoded-pixel checks. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { saveUploadedFile } from '../src/lib/upload';

async function main() {
  const cwd = process.cwd(), dir = await mkdtemp(path.join(tmpdir(), 'fomo-chart-image-quality-'));
  process.chdir(dir);
  try {
    const width = 3200, height = 1600;
    const pixels = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      pixels[i] = x % 9 === 0 ? 255 : 23;
      pixels[i + 1] = y % 11 === 0 ? 80 : 212;
      pixels[i + 2] = (x + y) % 5 === 0 ? 0 : 199;
      pixels[i + 3] = x < 12 ? 0 : 255;
    }
    const png = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
    const file = new File([new Uint8Array(png)], 'BTCUSDT-1.png', { type: 'image/png' });
    const result = await saveUploadedFile(file, 'ideas', 'test-only');
    const stored = await readFile(path.join(dir, 'public', result.url));
    const meta = await sharp(stored).metadata();
    assert.equal(meta.width, width, 'Chart width must not be reduced to 1200px');
    assert.equal(meta.height, height);
    assert.equal(meta.format, 'png', 'Chart must not be converted to lossy JPEG');
    assert.equal(result.name, 'BTCUSDT-1.png'); assert.equal(result.fileType, 'image');
    assert.deepEqual(await sharp(stored).ensureAlpha().raw().toBuffer(), pixels, 'Every chart pixel and alpha value is preserved');
    const small = await sharp({ create: { width: 80, height: 40, channels: 4, background: '#347f90' } }).png().toBuffer();
    const smallResult = await saveUploadedFile(new File([new Uint8Array(small)], 'small.png', { type: 'image/png' }), 'ideas', 'test-only');
    assert.equal((await sharp(await readFile(path.join(dir, 'public', smallResult.url))).metadata()).width, 80);
    for (const [type, size, format] of [['avatars', 200, 'jpeg'], ['messages', 1600, 'jpeg'], ['payment-qr', 800, 'png']] as const) {
      const item = await saveUploadedFile(file, type, 'test-only');
      const metadata = await sharp(await readFile(path.join(dir, 'public', item.url))).metadata();
      assert.equal(metadata.width, size); assert.equal(metadata.format, format);
    }
    console.log('PASS actual uploads: 3200x1600 chart PNG identical decoded pixels/alpha, no upscale, filename preserved; avatar/message/QR rules unchanged');
  } finally { process.chdir(cwd); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
