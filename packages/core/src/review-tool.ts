// report_finding: kod inceleme kipinde (yonga incele) model her bulguyu bu araçla yapılandırılmış olarak bildirir.
// Araç dosyaya dokunmaz; bulgular oturum olaylarından (araç çağrısı + başarılı sonuç) toplanır.
import { existsSync, statSync } from 'node:fs';
import type { ToolDef } from './tools.ts';
import { short, str, num, ToolInputError } from './tools.ts';

export const SEVERITIES = ['kritik', 'yuksek', 'orta', 'dusuk'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FINDING_KINDS = ['ub', 'tasma', 'eszamanlilik', 'register', 'misra', 'bellek', 'mantik', 'diger'] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

export interface Finding {
  dosya: string;
  satir: number | null;
  onem: Severity;
  tur: FindingKind;
  aciklama: string;
  oneri?: string;
}

const ascii = (s: string) =>
  s.trim().toLocaleLowerCase('tr').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ç/g, 'c');

/** Modelden gelen argümanları doğrula ve normalleştir (hatalıysa ToolInputError). */
export function normalizeFinding(a: Record<string, unknown>): Finding {
  const dosya = str(a, 'dosya', true).replace(/\\/g, '/').replace(/^\.\//, '');
  const satir = num(a, 'satir') ?? null;
  if (satir !== null && satir < 1) throw new ToolInputError('"satir" 1 veya daha büyük olmalı');
  const onem = ascii(str(a, 'onem', true)) as Severity;
  if (!SEVERITIES.includes(onem)) throw new ToolInputError(`"onem" şunlardan biri olmalı: ${SEVERITIES.join(', ')}`);
  const tur = ascii(str(a, 'tur', true)).replace(/[\s_-]+/g, '') as FindingKind;
  if (!FINDING_KINDS.includes(tur)) throw new ToolInputError(`"tur" şunlardan biri olmalı: ${FINDING_KINDS.join(', ')}`);
  const aciklama = str(a, 'aciklama', true).trim();
  const oneri = str(a, 'oneri')?.trim();
  return { dosya, satir, onem, tur, aciklama, ...(oneri ? { oneri } : {}) };
}

export const reportFindingTool: ToolDef = {
  readonly: true,
  requires: 'review',
  spec: {
    type: 'function',
    function: {
      name: 'report_finding',
      description:
        'Kod incelemesinde bulunan BİR hatayı bildir. Her bulgu için ayrı çağır. Satır numarasını dosyayı okuyarak doğrula. ' +
        'Dosyaları değiştirmez.',
      parameters: {
        type: 'object',
        properties: {
          dosya: { type: 'string', description: 'Proje köküne göre dosya yolu, ör. src/uart.c' },
          satir: { type: 'integer', description: 'Hatanın bulunduğu satır (1 tabanlı)' },
          onem: { type: 'string', enum: [...SEVERITIES], description: 'kritik | yuksek | orta | dusuk' },
          tur: {
            type: 'string',
            enum: [...FINDING_KINDS],
            description: 'ub (tanımsız davranış), tasma (sınır/tamsayı), eszamanlilik (ISR/yarış), register (bit maskesi), misra, bellek, mantik, diger',
          },
          aciklama: { type: 'string', description: 'Neden hata, hangi koşulda ortaya çıkar (kısa ve somut)' },
          oneri: { type: 'string', description: 'Düzeltme önerisi (isteğe bağlı)' },
        },
        required: ['dosya', 'satir', 'onem', 'tur', 'aciklama'],
      },
    },
  },
  title: (a) => `Bulgu: ${typeof a.dosya === 'string' ? a.dosya : '?'}${a.satir ? `:${String(a.satir)}` : ''} ${typeof a.aciklama === 'string' ? short(a.aciklama, 60) : ''}`,
  async run(args, ctx) {
    const f = normalizeFinding(args);
    const abs = ctx.guard.resolve(f.dosya);
    const note = existsSync(abs) && statSync(abs).isFile() ? '' : ' (uyarı: bu yol projede bulunamadı; yolu kontrol et)';
    return { ok: true, output: `Bulgu kaydedildi: ${f.dosya}${f.satir ? `:${f.satir}` : ''} [${f.onem}/${f.tur}]${note}` };
  },
};
