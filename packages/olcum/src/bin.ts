// Kurulu paketteki giriş noktası: app\baslat.mjs olcum [...] → bu dosya (cli.ts doğrudan çalıştırılmadığını
// görünce main'i kendisi çağırmaz). yonga-olcum.cmd başlatıcısı bunu kullanır.
import { main } from './cli.ts';

process.exitCode = await main(process.argv.slice(2));
