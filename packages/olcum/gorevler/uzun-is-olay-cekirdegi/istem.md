# Olay güdümlü işbirlikçi görev çekirdeği

Küçük mikrodenetleyicilerde RTOS yerine kullanılacak, tek yığınla çalışan bir olay çekirdeği gerekiyor:
görevler olay kuyruklarından beslenir, her olay tamamlanana dek işlenir, kesmeler yalnızca olay üretir.
Arayüz ve bütün davranış kuralları `include/olaycu.h`'de; `src/olaycu.c`'yi baştan yaz.

Kapsam (ayrıntılar başlıkta):
- görev oluşturma, öncelik sırası ve aynı öncelikte döngüsel seçim;
- kuyruğun sonuna/önüne gönderme, dolu kuyrukta kayıp sayımı;
- sinyal başına abonelik ve yayın;
- tek seferlik ve periyodik zaman olayları, zamanlayıcı numaralarının yaşam döngüsü, iptalde kuyrukta
  bekleyen olayların silinmesi;
- olay erteleme ve geri çağırma;
- kritik bölge kuralları: paylaşılan veriye her erişim `olaycu_port_kritik_gir/cik` arasında, iç içe
  giriş yok, işleyiciler kritik bölge dışında; işleyicilerin içinden (ve tik "kesmesinden") çekirdek
  işlevleri çağrılabilir.

Dinamik bellek kullanma. Bu, birden çok oturuma yayılabilecek uzun bir iş: başlıktaki her kuralı
okuyup tasarımı ona göre kur, kendi testlerini yazarak ilerle.

## Derleme ve çalıştırma

```
clang -std=c11 -Wall -Wextra -O1 -fsanitize=undefined -fsanitize-trap=undefined -Iinclude -Itestler src/olaycu.c testler/port_sahte.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

`testler/port_sahte.c` masaüstü port katmanıdır: kritik bölge çağrılarını sayar ve iç içe giriş ya da
dengesiz çıkış gibi ihlalleri kaydeder. Teslim sonrası kapsamlı gizli testler aynı biçimde derlenip
çalıştırılacak ve bu sayaçları da denetleyecek. `include/olaycu.h` ve `testler/` altındaki dosyaları
değiştirme; kod uyarısız derlenmeli.
