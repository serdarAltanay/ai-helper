/** Panoya kopyalar. Düz HTTP (LAN) üzerinde navigator.clipboard yoktur; eski yönteme düşer. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* eski yönteme geç */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

const dtf = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'medium' });
const tf = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });

export function fmtDateTime(iso: string): string {
  return dtf.format(new Date(iso));
}

export function fmtTime(iso: string): string {
  return tf.format(new Date(iso));
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function fmtDuration(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} g ${h} sa`;
  if (h) return `${h} sa ${m} dk`;
  return `${m} dk`;
}

/** Sohbet listesini zamana göre gruplar. */
export function groupByAge<T extends { updatedAt: string }>(items: T[]): { label: string; items: T[] }[] {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const t0 = startOfToday.getTime();
  const buckets: { label: string; min: number; items: T[] }[] = [
    { label: 'Bugün', min: t0, items: [] },
    { label: 'Dün', min: t0 - 86_400_000, items: [] },
    { label: 'Son 7 gün', min: t0 - 7 * 86_400_000, items: [] },
    { label: 'Son 30 gün', min: t0 - 30 * 86_400_000, items: [] },
    { label: 'Daha eski', min: -Infinity, items: [] },
  ];
  for (const it of items) {
    const t = new Date(it.updatedAt).getTime();
    buckets.find((b) => t >= b.min)!.items.push(it);
  }
  return buckets.filter((b) => b.items.length > 0);
}
