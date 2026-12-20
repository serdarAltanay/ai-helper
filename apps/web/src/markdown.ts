import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import cpp from 'highlight.js/lib/languages/cpp';
import c from 'highlight.js/lib/languages/c';
import armasm from 'highlight.js/lib/languages/armasm';
import x86asm from 'highlight.js/lib/languages/x86asm';
import cmake from 'highlight.js/lib/languages/cmake';
import makefile from 'highlight.js/lib/languages/makefile';
import bash from 'highlight.js/lib/languages/bash';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import json from 'highlight.js/lib/languages/json';
import yaml from 'highlight.js/lib/languages/yaml';
import xml from 'highlight.js/lib/languages/xml';
import ini from 'highlight.js/lib/languages/ini';
import diff from 'highlight.js/lib/languages/diff';
import markdown from 'highlight.js/lib/languages/markdown';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import rust from 'highlight.js/lib/languages/rust';
import plaintext from 'highlight.js/lib/languages/plaintext';

// Yalnızca gömülü/sistem yazılımında karşılaşılan diller kaydedilir (paket boyutu küçük kalsın).
const langs = { cpp, c, armasm, x86asm, cmake, makefile, bash, powershell, python, json, yaml, xml, ini, diff, markdown, typescript, javascript, rust, plaintext };
for (const [name, def] of Object.entries(langs)) hljs.registerLanguage(name, def);
hljs.registerAliases(['h', 'hpp', 'cc', 'cxx', 'hh', 'ino'], { languageName: 'cpp' });
hljs.registerAliases(['asm', 's', 'arm'], { languageName: 'armasm' });
hljs.registerAliases(['sh', 'shell', 'console'], { languageName: 'bash' });
hljs.registerAliases(['ps1', 'pwsh'], { languageName: 'powershell' });
hljs.registerAliases(['ld', 'linker'], { languageName: 'plaintext' });

const ONIZLENEBILIR = new Set(['html', 'htm', 'xhtml', 'svg']);

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }) {
      const language = (lang ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      const known = language && hljs.getLanguage(language);
      const body = known ? hljs.highlight(text, { language, ignoreIllegals: true }).value : escapeHtml(text);
      // HTML/SVG kendi penceresinde (yalıtılmış çerçevede) önizlenir; CSV/TSV Excel dosyasına çevrilebilir.
      const onizle = ONIZLENEBILIR.has(language) || (language === 'xml' && /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text));
      const excel = language === 'csv' || language === 'tsv';
      return (
        `<div class="codeblock" data-lang="${escapeHtml(language)}"><div class="codeblock-head"><span class="lang">${escapeHtml(language || 'metin')}</span>` +
        `<span class="codeblock-actions">` +
        (onizle ? `<button type="button" class="copy-btn" data-onizle>Önizle</button>` : '') +
        (excel ? `<button type="button" class="copy-btn" data-excel>Excel</button>` : '') +
        `<button type="button" class="copy-btn" data-indir>İndir</button>` +
        `<button type="button" class="copy-btn" data-copy>Kopyala</button></span></div>` +
        `<pre><code class="hljs">${body}</code></pre></div>`
      );
    },
  },
});

/** Model çıktısını güvenli HTML'e çevirir (DOMPurify ile temizlenir: model çıktısı güvenilmez veridir). */
export function renderMarkdown(src: string): string {
  const html = marked.parse(src, { async: false }) as string;
  return DOMPurify.sanitize(html, { ADD_ATTR: ['data-copy', 'data-indir', 'data-onizle', 'data-excel', 'data-lang'] });
}

/** Kod bloğu dilinden dosya uzantısı (indirmede). */
const UZANTI: Record<string, string> = {
  cpp: 'cpp', 'c++': 'cpp', cc: 'cc', cxx: 'cxx', hpp: 'hpp', hh: 'hh', h: 'h', c: 'c', ino: 'ino',
  armasm: 's', asm: 's', s: 's', arm: 's', x86asm: 'asm', ld: 'ld', linker: 'ld',
  python: 'py', py: 'py', bash: 'sh', sh: 'sh', shell: 'sh', console: 'txt', powershell: 'ps1', ps1: 'ps1', pwsh: 'ps1', bat: 'bat', cmd: 'bat',
  json: 'json', yaml: 'yaml', yml: 'yml', toml: 'toml', ini: 'ini', xml: 'xml', html: 'html', htm: 'html', xhtml: 'xhtml', svg: 'svg',
  css: 'css', csv: 'csv', tsv: 'tsv', sql: 'sql', diff: 'diff', patch: 'patch', markdown: 'md', md: 'md',
  typescript: 'ts', ts: 'ts', javascript: 'js', js: 'js', rust: 'rs', rs: 'rs', go: 'go', java: 'java', cs: 'cs', csharp: 'cs',
  cmake: 'cmake', makefile: 'mk', make: 'mk', dockerfile: 'Dockerfile', plaintext: 'txt', text: 'txt', txt: 'txt', metin: 'txt',
};

/**
 * İndirilecek dosyanın adı: ilk satırda dosya adı yorumu varsa ("// uart.cpp", "# dosya: build.sh") o ad,
 * yoksa "kod.<uzantı>".
 */
export function kodDosyaAdi(dil: string, kod: string): string {
  const ilk = kod.split('\n', 1)[0] ?? '';
  const m = /^\s*(?:\/\/|#|--|;|\/\*|<!--)\s*(?:(?:dosya|file|filename)\s*:\s*)?([\w.\-/\\]+\.[A-Za-z0-9]{1,8})\s*(?:\*\/|-->)?\s*$/i.exec(ilk);
  if (m) return m[1]!.split(/[\\/]/).pop()!;
  if (dil === 'cmake') return 'CMakeLists.txt';
  if (dil === 'makefile' || dil === 'make') return 'Makefile';
  if (dil === 'dockerfile') return 'Dockerfile';
  return `kod.${UZANTI[dil] ?? 'txt'}`;
}
