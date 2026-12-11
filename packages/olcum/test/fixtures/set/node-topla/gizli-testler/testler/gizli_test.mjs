import { bol, carp, topla } from '../src/islem.mjs';
const testler = [
  ['topla', () => topla(2, 3) === 5 && topla(-1, 1) === 0],
  ['carp', () => carp(4, 5) === 20],
  ['bol', () => bol(9, 3) === 3 && bol(1, 0) === null],
];
let g = 0;
for (const [ad, f] of testler) {
  let ok = false;
  try {
    ok = f();
  } catch {}
  if (ok) g++;
  console.log(`TEST ${ad} ${ok ? 'GECTI' : 'KALDI'}`);
}
console.log(`SONUC ${g}/${testler.length}`);
process.exitCode = g === testler.length ? 0 : 1;
