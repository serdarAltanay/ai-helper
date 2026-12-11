#ifndef OLAYCU_H
#define OLAYCU_H

/*
 * Olaycu: olay güdümlü, işbirlikçi görev çekirdeği (tek yığın, kesme yok, dinamik bellek yok).
 *
 * Her görev bir öncelik, bir işleyici ve kendi olay kuyruğundan (depolama çağırandan) oluşur. Çekirdek her
 * adımda bir olayı bir göreve teslim eder: işleyici o olay için çağrılır ve dönene kadar başka hiçbir
 * işleyici çalışmaz (tamamlanana dek çalışma). İşleyicilerin içinde gönderilen/yayınlanan olaylar
 * kuyruğa girer, hemen işlenmez.
 *
 * Görev seçimi (olaycu_bir_adim):
 *   - Kuyruğunda olay bulunan en yüksek öncelikli görev seçilir (öncelik 0..7, 7 en yüksek).
 *   - Aynı öncelikte birden çok hazır görev varsa döngüsel sıra uygulanır: o öncelikte en son olay
 *     işlenen görevden sonra gelen (görev numarası sırasıyla, sona varınca başa dönerek) ilk hazır görev
 *     seçilir; o öncelikte henüz olay işlenmediyse en küçük numaralı hazır görev.
 *   - Görevin kuyruğunun önündeki olay alınır ve işleyici çağrılır.
 *
 * Eşzamanlılık: olay_gonder, olay_one_gonder, olay_yayinla ve olaycu_tik kesme bağlamından da
 * çağrılabilir. Çekirdek, paylaşılan verinin (kuyruklar, zamanlayıcılar, abonelikler) her okunup
 * yazılmasını olaycu_port_kritik_gir/cik arasında yapar; kritik bölgeleri iç içe açmaz, her girişi bir
 * çıkışla kapatır ve işleyicileri kritik bölge dışında çağırır.
 *
 * İşleyiciler olaycu_baslat, olaycu_bir_adim ve olaycu_calistir dışındaki bütün işlevleri çağırabilir.
 */

#include <stdbool.h>
#include <stdint.h>

#define OLAYCU_AZAMI_GOREV 16
#define OLAYCU_ONCELIK_SAYISI 8
#define OLAYCU_AZAMI_ZAMANLAYICI 32
#define OLAYCU_SINYAL_SAYISI 64 /* abone olunabilen/yayınlanabilen sinyaller: 0..63 */

#define SINYAL_BASLA 0u /* görev oluşturulunca kuyruğuna konan ilk olay (veri 0) */

typedef struct {
    uint16_t sinyal;
    uint8_t kaynak; /* çekirdek doldurur: zamanlayıcı olayında zaman_no + 1, diğer olaylarda 0 */
    uint32_t veri;
} olay_t;

typedef int8_t gorev_no_t; /* oluşturma sırasıyla 0, 1, 2, ... */
typedef int8_t zaman_no_t;

typedef void (*isleyici_t)(gorev_no_t g, const olay_t *o, void *baglam);

/* Platform katmanının sağladığı kritik bölge işlevleri (iç içe çağrılamaz). */
void olaycu_port_kritik_gir(void);
void olaycu_port_kritik_cik(void);

/* Bütün görevleri, abonelikleri ve zamanlayıcıları siler; zaman 0'a döner. Görev numaraları yeniden
 * 0'dan başlar. */
void olaycu_baslat(void);

/* ------------------------------------------------------------------------------------------ görevler */

/*
 * Görev oluşturur ve kuyruğuna SINYAL_BASLA olayını koyar. kuyruk, kuyruk_boyu olaylık depodur ve görev
 * yaşadığı sürece çağırana ait kalır. Geçersiz öncelik, NULL işleyici/kuyruk, kuyruk_boyu 0 ya da tablo
 * doluysa -1.
 */
gorev_no_t gorev_olustur(uint8_t oncelik, isleyici_t isleyici, void *baglam, olay_t *kuyruk, uint8_t kuyruk_boyu);

/* Kuyrukta bekleyen olay sayısı (geçersiz görevde 0). */
uint8_t gorev_bekleyen(gorev_no_t g);

/* Kuyruk dolu olduğu için bu göreve ulaşamayan olay sayısı (gönderme, yayın ve zamanlayıcı kaynaklı). */
uint32_t gorev_kayip(gorev_no_t g);

/* -------------------------------------------------------------------------------------------- olaylar */

/* Olayı hedefin kuyruğunun sonuna ekler. 0; kuyruk doluysa -1 (kayıp sayılır); geçersiz hedefte -2. */
int olay_gonder(gorev_no_t hedef, uint16_t sinyal, uint32_t veri);

/* Olayı kuyruğun önüne ekler (o görev için sıradaki olay olur). Dönüşler olay_gonder gibi. */
int olay_one_gonder(gorev_no_t hedef, uint16_t sinyal, uint32_t veri);

/* Aboneliği başlatır/bırakır. Zaten abone olmak ya da abone değilken bırakmak hata değildir (0).
 * Geçersiz görev ya da sinyal >= OLAYCU_SINYAL_SAYISI ise -1. */
int abone_ol(gorev_no_t g, uint16_t sinyal);
int abonelik_birak(gorev_no_t g, uint16_t sinyal);

/* Olayı sinyalin bütün abonelerinin kuyruğuna (sonuna) ekler; kuyruğa giren kopya sayısını döndürür
 * (kuyruğu dolu aboneler kayıp sayar). sinyal >= OLAYCU_SINYAL_SAYISI ise -1. */
int olay_yayinla(uint16_t sinyal, uint32_t veri);

/* ------------------------------------------------------------------------------------- zamanlayıcılar */

/*
 * Zaman olayı kurar: şimdiki zaman T ise T + ilk_tik anındaki olaycu_tik çağrısında, periyot_tik > 0 ise
 * sonra her periyot_tik'te bir hedefe (sinyal, veri) olayı gönderilir. veri, zamanlayıcının o ana kadar
 * kaç kez dolduğudur (1, 2, 3, ...; kuyruk dolu olduğu için kaybolanlar da sayılır); kaynak = zaman_no + 1.
 * En küçük boş zaman numarasını döndürür; geçersiz hedef, ilk_tik 0 ya da boş yer yoksa -1.
 *
 * Tek seferlik (periyot_tik 0) zamanlayıcı, olayı hedefe teslim edilirken (işleyici çağrılmadan hemen
 * önce) ya da olayı kuyruk dolu olduğu için kaybolursa serbest kalır; numarası yeniden kullanılabilir.
 */
zaman_no_t zaman_olayi_kur(gorev_no_t hedef, uint16_t sinyal, uint32_t ilk_tik, uint32_t periyot_tik);

/*
 * Zamanlayıcıyı durdurur, numarasını serbest bırakır ve onun hedef kuyruğunda henüz teslim edilmemiş
 * bütün olaylarını siler (diğer olayların sırası korunur). Kurulu değilse -1, başarıda 0.
 */
int zaman_olayi_iptal(zaman_no_t z);

/* Tik kesmesinden çağrılır: zamanı bir artırır ve zamanı gelen zamanlayıcıların olaylarını, zamanlayıcı
 * numarası sırasıyla gönderir. Olay teslim etmez. */
void olaycu_tik(void);

/* olaycu_baslat'tan beri olaycu_tik çağrı sayısı. */
uint32_t olaycu_zaman(void);

/* ------------------------------------------------------------------------------------------ erteleme */

/* Göreve en çok boyu olaylık erteleme deposu verir (bir kez; ikinci çağrı ya da geçersiz argüman -1). */
int gorev_erteleme_ayarla(gorev_no_t g, olay_t *depo, uint8_t boyu);

/* Olayın kopyasını görevin erteleme deposunun sonuna koyar (kaynak alanı 0 yapılarak). Depo yoksa ya da
 * doluysa -1 (kayıp sayılmaz), başarıda 0. Genellikle işleyici, o an işleyemediği olayı saklamak için
 * çağırır. */
int olay_ertele(gorev_no_t g, const olay_t *o);

/* Erteleme deposundaki en eski olayı görevin kuyruğunun önüne taşır ve true döner. Depo boşsa ya da
 * kuyruk doluysa hiçbir şeyi değiştirmeden false döner. */
bool olay_geri_cagir(gorev_no_t g);

/* ----------------------------------------------------------------------------------------- çalıştırma */

/* Bir olay teslim eder (bkz. görev seçimi); bekleyen olay yoksa false. */
bool olaycu_bir_adim(void);

/* En çok azami_adim olay teslim eder ya da olay kalmayınca durur; olay kalmadığı için durduysa ve bosta
 * NULL değilse bosta'yı bir kez çağırır. Teslim edilen olay sayısını döndürür. */
uint32_t olaycu_calistir(uint32_t azami_adim, void (*bosta)(void));

#endif
