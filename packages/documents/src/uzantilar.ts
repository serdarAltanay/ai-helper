// Desteklenen dosya uzantıları — tek kaynak. Web arayüzü de bu dosyayı içe aktarır (dosya seçicinin accept listesi),
// bu yüzden burada node API'si ya da başka bir modül kullanılmaz.

type BelgeTuru = 'pdf' | 'docx' | 'xlsx' | 'md' | 'txt' | 'html';

/** Düz metin olarak okunan uzantılar: kaynak kod, ayar ve veri dosyaları. */
export const METIN_UZANTILARI: readonly string[] = [
  '.txt', '.text', '.log', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.ini', '.cfg', '.conf', '.toml', '.rst', '.adoc',
  '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh', '.hxx', '.inc', '.s', '.asm', '.ld', '.lds', '.cmake', '.mk', '.py', '.sh', '.ps1', '.bat',
  '.svd', '.dts', '.dtsi',
];

/** Uzantı (küçük harf, noktalı) → belge türü. Uzantısız "Makefile" ayrıca metin sayılır. */
export const UZANTI_TURU: ReadonlyMap<string, BelgeTuru> = new Map<string, BelgeTuru>([
  ['.pdf', 'pdf'],
  ['.docx', 'docx'],
  ['.docm', 'docx'],
  ['.xlsx', 'xlsx'],
  ['.xlsm', 'xlsx'],
  ['.md', 'md'],
  ['.markdown', 'md'],
  ['.html', 'html'],
  ['.htm', 'html'],
  ['.xhtml', 'html'],
  ...METIN_UZANTILARI.map((e): [string, BelgeTuru] => [e, 'txt']),
]);

/** Desteklenen bütün uzantılar (dosya seçicinin accept değeri bunlardan oluşur). */
export const BELGE_UZANTILARI: readonly string[] = [...UZANTI_TURU.keys()];
