import type { GatewayConfig } from './config.ts';
import type { Db } from './db.ts';
import type { AccessControl } from './security.ts';
import type { BackendRegistry } from './backends.ts';
import type { RagService } from './rag.ts';
import type { BackupService } from './backup.ts';
import type { EkDeposu } from './ekler.ts';
import type { GorselUretici } from './gorsel-uretim.ts';
import type { IstemciDeposu } from './istemci.ts';

/** Rotalara geçirilen ortak bağımlılıklar. */
export interface Deps {
  db: Db;
  cfg: GatewayConfig;
  access: AccessControl;
  registry: BackendRegistry;
  rag: RagService;
  backups: BackupService;
  ekler: EkDeposu;
  gorsel: GorselUretici;
  istemciler: IstemciDeposu;
  version: string;
}
