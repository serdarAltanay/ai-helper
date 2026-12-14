// Tur doğrulaması: ajan C/C++ kodunu değiştirip derlemeden turu bitirmesin.
//
// - Yazılan her C/C++ dosyası anında derleyiciyle denetlenir (quickCheck); hatalar araç sonucuna eklenir.
// - Model turu bitirmek istediğinde son değişiklikten sonra başarılı bir derleme yoksa ya da derleyici hatası
//   kaldıysa bir kez uyarılır (steer) ve devam eder. İkinci kez bitirirse tur özetine durum yazılır
//   ("derlenmedi" / "hatali"); kullanıcı doğrulanmamış kodu "hazır" sanmasın.
//
// Küçük modeller sistem isteminin "derle ve doğrula" kuralını sık atlıyor; bu denetim modelden bağımsız çalışır.
import type { CommandRecord, TurnVerification } from '@yonga/protocol';
import { BUILD_FILE_RE, C_SOURCE_RE, formatDiagnostics, isBuildCommand, type QuickCheckResult } from '@yonga/embedded';

/** Değişince derleme gerektiren dosya mı (C/C++ kaynak/başlık ya da CMake/Make dosyası). */
export function isCodePath(rel: string): boolean {
  return C_SOURCE_RE.test(rel) || BUILD_FILE_RE.test(rel);
}

export class TurnVerify {
  private seq = 0;
  /** Son kod değişikliğinin sırası (0: turda kod değişmedi). */
  lastChange = 0;
  /** Son başarılı derlemenin sırası. */
  lastBuildOk = 0;
  /** Son anında denetimde hata çıkan dosyalar (göreli yol → hata sayısı). */
  readonly errors = new Map<string, number>();
  /** Model bu turda bir kez uyarıldı. */
  nudged = false;
  /** Bu turda tam listesi gösterilen hata imzaları (aynı başlık hatası her dosyada tekrar gösterilmez). */
  readonly shown = new Set<string>();

  codeChanged(): void {
    this.lastChange = ++this.seq;
  }

  checked(rel: string, errors: number): void {
    if (errors > 0) this.errors.set(rel, errors);
    else this.errors.delete(rel);
  }

  built(): void {
    this.lastBuildOk = ++this.seq;
    this.errors.clear();
  }

  /** run_command/build araçlarının çalıştırdığı komutlar: başarılı derleme komutu derleme sayılır. */
  commands(recs: CommandRecord[]): void {
    for (const r of recs) if (r.exitCode === 0 && !r.timedOut && isBuildCommand(r.command)) this.built();
  }

  get compiledAfterChange(): boolean {
    return this.lastBuildOk > this.lastChange;
  }

  /** Turda kod değişti ve doğrulanmadı. */
  pending(): boolean {
    return this.lastChange > 0 && (!this.compiledAfterChange || this.errors.size > 0);
  }

  /** Hata kaydı olan dosyaları yeniden denetler (model başka bir dosyada düzeltmiş olabilir). */
  async refresh(check: (rel: string) => Promise<number | null>): Promise<void> {
    for (const rel of [...this.errors.keys()].slice(0, 12)) {
      const n = await check(rel);
      if (n !== null) this.checked(rel, n);
    }
  }

  status(): TurnVerification | undefined {
    if (!this.lastChange) return undefined;
    if (this.errors.size) return { durum: 'hatali', hatalar: Object.fromEntries(this.errors) };
    return { durum: this.compiledAfterChange ? 'derlendi' : 'derlenmedi' };
  }
}

/** Tur sonunda modele gönderilen uyarı. */
export function nudgeText(v: TurnVerify, how: string): string {
  const problems: string[] = [];
  if (v.errors.size) problems.push(`şu dosyalarda derleyici hataları duruyor: ${[...v.errors].map(([f, n]) => `${f} (${n} hata)`).join(', ')}`);
  if (!v.compiledAfterChange) problems.push('son değişiklikten sonra başarılı bir derleme yok');
  return (
    `[Sistem denetimi: bu turda C/C++ kodunu değiştirdin ama ${problems.join(' ve ')}. Turu bitirmeden ${how}; ` +
    'hataları düzelt ve yeniden derle. Derleme bu ortamda gerçekten mümkün değilse (derleyici yok, üretici SDK\'sı ya da başlığı eksik) ' +
    'son mesajında bunu açıkça "DERLENMEDİ" diye yaz ve nedenini söyle. Derlenmemiş kodu "hazır" ya da "tamamlandı" diye sunma.]'
  );
}

/** Sık görülen ve küçük modellerin yanlış yorumladığı derleyici hataları için ipucu. */
export function diagnosticHints(r: QuickCheckResult): string[] {
  const hints: string[] = [];
  const text = r.diagnostics.map((d) => `${d.file ?? ''} ${d.message} ${(d.notes ?? []).join(' ')}`).join('\n');
  if (/(ws2def|winsock2?|ws2ipdef)\.h/i.test(text) && /redefinition|expected identifier|previous definition/i.test(text))
    hints.push('İpucu: winsock.h ile winsock2.h çakışıyor. <winsock2.h> (ve <ws2tcpip.h>) <windows.h>\'den ÖNCE eklenmeli ya da <windows.h>\'den önce #define WIN32_LEAN_AND_MEAN yazılmalı. MSVC\'de de aynı hata çıkar.');
  if (/\bERROR\b/.test(text) && /expected identifier/i.test(text))
    hints.push('İpucu: ERROR, DELETE, IN, OUT, min, max gibi adlar Windows başlıklarında makrodur; enum değerlerinde başka ad kullan (ör. Error, Hata) ya da NOMINMAX tanımla.');
  return hints;
}

/** Yazılan dosyanın anında denetim sonucu: araç çıktısına eklenir. "shown" verilirse aynı hata tekrar listelenmez. */
export function checkNote(r: QuickCheckResult, shown?: Set<string>): string {
  const how = `${r.compiler} -fsyntax-only${r.flags === 'tahmin' ? ', tahmini include yolları' : ''}`;
  if (r.timedOut) return `\n\n[Derleyici denetimi zaman aşımına uğradı (${how}).]`;
  if (r.toolchainMissing)
    return (
      `\n\n[Derleyici denetimi yapılamadı: ${r.compiler} bu bilgisayarda standart kütüphane başlığını bulamıyor (<${r.missingHeader}>). ` +
      'Bu senin kodunun hatası değil, derleyici kurulumu eksik (Windows programı derlemek için Visual Studio Build Tools: MSVC + Windows SDK gerekir). ' +
      'Başlığı kaldırmaya ya da kodu buna göre değiştirmeye çalışma. Gömülü projede projenin kendi derleme komutunu kullan; derleme hiç mümkün değilse ' +
      'son mesajında "DERLENMEDİ" diye yaz ve nedenini söyle.]'
    );
  const missing = r.missingHeader
    ? `\n\`${r.missingHeader}\` bulunamadığı için denetim orada durdu. Projenin kendi başlığıysa ve henüz yazmadıysan yaz ya da include yolunu düzelt; ` +
      'bir üretici SDK\'sının başlığıysa ve projede yoksa o API\'yi uydurma, kullanıcıdan SDK başlıklarını iste.'
    : '';
  if (r.errors > 0) {
    const ds = [...r.diagnostics].sort((a, b) => (a.severity === 'hata' ? 0 : 1) - (b.severity === 'hata' ? 0 : 1));
    const first = ds[0]!;
    const sig = `${first.file}:${first.line}:${first.message}`;
    const hints = diagnosticHints(r);
    const tail =
      '\nBu hataları "başka derleyicide çalışır" diye geçme: clang ve MSVC çoğu hatayı aynı verir. Hata bir başlık dosyasında ' +
      'görünse de nedeni çoğu zaman senin dosyandaki include sırası ya da tanımdır.' + (hints.length ? `\n${hints.join('\n')}` : '');
    if (shown?.has(sig))
      return `\n\nDerleyici denetimi (${how}): ${r.errors} hata; bu turda daha önce gösterilenin aynısı (${first.file}:${first.line}: ${first.message}). Ortak nedeni (büyük olasılıkla eklediğin bir başlık) düzelt.${hints.length ? `\n${hints.join('\n')}` : ''}`;
    shown?.add(sig);
    return `\n\nDerleyici denetimi (${how}): ${r.errors} hata${r.warnings ? `, ${r.warnings} uyarı` : ''}. Hemen düzelt:${missing}\n${formatDiagnostics(ds, 10)}${tail}`;
  }
  const warn = r.warnings ? ` (${r.warnings} uyarı)${r.warnings <= 5 ? `\n${formatDiagnostics(r.diagnostics, 5)}` : ''}` : '';
  return `\n\nDerleyici denetimi (${how}): hata yok${warn}.${missing}`;
}
