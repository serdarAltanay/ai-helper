// Sahte sd-cli (stable-diffusion.cpp): görsel üretim testlerinde gerçek programın yerine node ile çalışır.
//   --list-devices      cihaz listesi (Intel + NVIDIA + CPU)
//   istemde [bellek]    GPU belleği yetmedi hatası
//   istemde [yavas]     adım başına 200 ms (iptal denemesi)
// SAHTE_SD_KAYIT ortam değişkeni verilirse argümanlar ve istem o dosyaya yazılır.
import { readFileSync, writeFileSync } from 'node:fs';
import zlib from 'node:zlib';

const a = process.argv.slice(2);
if (a.includes('--list-devices')) {
  process.stdout.write('Vulkan0\tIntel(R) Iris(R) Xe Graphics\nVulkan1\tNVIDIA GeForce RTX Test\nCPU\tTest CPU\n');
  process.exit(0);
}
const arg = (k) => {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : undefined;
};
const prompt = readFileSync(arg('--prompt-file'), 'utf8');
if (process.env.SAHTE_SD_KAYIT) writeFileSync(process.env.SAHTE_SD_KAYIT, JSON.stringify({ args: a, prompt }));
if (prompt.includes('[bellek]')) {
  process.stderr.write('[ERROR] ggml_vulkan: Device memory allocation of size 4294967296 failed.\n[ERROR] ErrorOutOfDeviceMemory\n');
  process.exit(1);
}
const steps = Number(arg('--steps') ?? 8);
const w = Math.max(1, Math.round(Number(arg('-W') ?? 512) / 64));
const h = Math.max(1, Math.round(Number(arg('-H') ?? 512) / 64));
process.stderr.write('[INFO ] stable-diffusion.cpp: loading diffusion model from model.gguf\n');
process.stderr.write('[INFO ] get_learned_condition completed\n');
const gecikme = prompt.includes('[yavas]') ? 200 : 15;
for (let i = 1; i <= steps; i++) {
  process.stderr.write(`  |${'='.repeat(i)}>${' '.repeat(steps - i)}| ${i}/${steps} - 0.05s/it\r`);
  await new Promise((r) => setTimeout(r, gecikme));
}
process.stderr.write('\n[INFO ] decoding 1 latents\n');
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(w, 0);
ihdr.writeUInt32BE(h, 4);
ihdr[8] = 8;
ihdr[9] = 2;
const row = Buffer.alloc(1 + w * 3, 90);
row[0] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(arg('-o'), png);
process.stderr.write('[INFO ] save result image to output.png\n');
