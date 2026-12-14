// Günlük veritabanı yedeği: SQLite çevrimiçi yedek API'si (servis durmadan, tutarlı kopya).
//
//   <backupDir>\gunluk-YYYY-MM-DD.db     her gün bir kez (açılışta o günün yedeği yoksa hemen)
//   <backupDir>\elle-YYYYMMDD-HHMMSS.db  yönetim panelinden "Şimdi yedekle"
//   <backupDir>\guncelleme-oncesi-*.db   yonga-kurulum'un güncelleme/geri alma öncesi aldığı yedekler
//
// Yedekler tek dosyadır (journal_mode=DELETE); geri yüklemek için servis durdurulup yonga.db ile değiştirilir.
// Doküman özgünleri (dataDir\documents) yedeğe girmez; içerik özetiyle adlandırıldıkları için o klasörü ayrıca
// kopyalamak yeterlidir.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import type { Db } from './db.ts';

export interface BackupFile {
  file: string;
  name: string;
  sizeBytes: number;
  createdAt: string;
}

/** Yerel tarih (yönetici dosya adlarını kendi saatine göre okur). */
const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export class BackupService {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<BackupFile> | null = null;
  private readonly db: Db;
  private readonly dir: string;
  private readonly keepDays: number;
  private readonly log: (msg: string) => void;

  constructor(db: Db, dir: string, keepDays: number, log: (msg: string) => void) {
    this.db = db;
    this.dir = dir;
    this.keepDays = keepDays;
    this.log = log;
  }

  start(): void {
    if (this.keepDays <= 0) return;
    const tick = () => {
      if (!existsSync(join(this.dir, `gunluk-${day()}.db`))) {
        this.run('gunluk').catch((err: Error) => this.log(`günlük yedek alınamadı: ${err.message}`));
      }
    };
    // Açılıştan biraz sonra (göçler ve kuyruk başlangıcı bitsin), sonra saatte bir kontrol.
    setTimeout(tick, 30_000).unref();
    this.timer = setInterval(tick, 3_600_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Yedek alır; aynı anda ikinci istek gelirse ilkinin sonucunu bekler. */
  run(kind: 'gunluk' | 'elle'): Promise<BackupFile> {
    if (this.running) return this.running;
    this.running = this.doRun(kind).finally(() => (this.running = null));
    return this.running;
  }

  private async doRun(kind: 'gunluk' | 'elle'): Promise<BackupFile> {
    mkdirSync(this.dir, { recursive: true });
    const now = new Date();
    const name =
      kind === 'gunluk'
        ? `gunluk-${day(now)}.db`
        : `elle-${day(now).replace(/-/g, '')}-${[now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('')}.db`;
    const dest = join(this.dir, name);
    const tmp = `${dest}.yaziliyor`;
    rmSync(tmp, { force: true });
    const started = Date.now();
    await backup(this.db, tmp);
    const d = new DatabaseSync(tmp);
    d.exec('PRAGMA journal_mode=DELETE');
    d.close();
    renameSync(tmp, dest);
    const sizeBytes = statSync(dest).size;
    this.log(`yedek alındı: ${dest} (${(sizeBytes / 1048576).toFixed(1)} MB, ${Date.now() - started} ms)`);
    if (kind === 'gunluk') this.prune();
    return { file: dest, name, sizeBytes, createdAt: now.toISOString() };
  }

  /** Eski günlük yedekleri siler (elle alınanlara ve güncelleme yedeklerine dokunmaz). */
  private prune(): void {
    const daily = this.list().filter((b) => b.name.startsWith('gunluk-'));
    for (const b of daily.slice(this.keepDays)) rmSync(b.file, { force: true });
  }

  list(): BackupFile[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((f) => f.endsWith('.db'))
      .map((name) => {
        const file = join(this.dir, name);
        const st = statSync(file);
        return { file, name, sizeBytes: st.size, createdAt: st.mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
