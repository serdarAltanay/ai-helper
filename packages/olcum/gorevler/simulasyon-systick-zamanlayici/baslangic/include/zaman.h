#ifndef ZAMAN_H
#define ZAMAN_H

/*
 * SysTick tabanlı tik sayacı ve yazılım zamanlayıcıları (STM32F405, HCLK 168 MHz, 1 ms tik).
 *
 * Çekirdek yazmaçları:
 *   SYST_CSR  0xE000E010  ENABLE (bit 0), TICKINT (bit 1), CLKSOURCE (bit 2, 1 = işlemci saati)
 *   SYST_RVR  0xE000E014  yeniden yükleme değeri (tik başına saat sayısı - 1)
 *   SYST_CVR  0xE000E018  geçerli değer (yazmak sıfırlar)
 *   SHPR3     0xE000ED20  bit 31..24: SysTick önceliği, bit 23..16: PendSV önceliği
 *
 * Kesme işleyicisi SysTick_Handler bu modülde tanımlanır. Her tikte önce sayaç bir artar, sonra süresi
 * dolan zamanlayıcıların geri çağırma işlevleri kesme bağlamında çağrılır; işlev içinde
 * zaman_simdi() o tikin değerini döndürür.
 */

#include <stdbool.h>
#include <stdint.h>

#define ZAMAN_HCLK_HZ 168000000u
#define ZAMAN_TIK_HZ 1000u

typedef void (*zaman_geri_t)(void *baglam);

/*
 * Zamanlayıcı nesnesi kullanıcıya aittir (genellikle statik); ilk kullanımdan önce sıfırlanmış olmalıdır.
 * Alanları yalnız bu modül kullanır; hepsini kullanmak zorunlu değildir.
 */
typedef struct zamanlayici {
    struct zamanlayici *sonraki;
    uint32_t bitis;
    uint32_t periyot;
    zaman_geri_t fn;
    void *baglam;
    uint8_t kurulu;
} zamanlayici_t;

/*
 * Tik sayacını ilk_tik değerine ayarlar, kurulu bütün zamanlayıcıları iptal eder ve SysTick'i
 * 1 ms tik üretecek biçimde başlatır: önce sayacı durdurur, RVR = HCLK/1000 - 1, CVR sıfırlanır,
 * SysTick önceliği en düşük (0xF0) yapılır (SHPR3'ün diğer alanlarına dokunulmaz), son olarak
 * CSR = CLKSOURCE | TICKINT | ENABLE. Tekrar çağrılabilir.
 */
void zaman_baslat(uint32_t ilk_tik);

/* Geçerli tik değeri. 32 bitte sarar (0xFFFFFFFF'ten sonra 0). */
uint32_t zaman_simdi(void);

/*
 * Çağrı anındaki tikten itibaren en az ms tik geçene kadar bekler (zaman_simdi() - baslangic >= ms);
 * beklerken işlemciyi WFI ile uyutur. Sayacın sarmasından etkilenmez. ms = 0 ise hemen döner.
 */
void zaman_bekle(uint32_t ms);

/*
 * Zamanlayıcıyı kurar: çağrı anındaki tik T ise fn(baglam) ilk kez T + ilk_ms tikinde çağrılır;
 * periyot_ms > 0 ise sonra T + ilk_ms + k * periyot_ms tiklerinde (kayma birikmeden) tekrarlanır,
 * periyot_ms = 0 ise bir kez çağrılır ve zamanlayıcı kurulu olmaktan çıkar (fn çağrılmadan önce).
 * Zaten kurulu bir zamanlayıcı yeniden kurulursa eski kurulumu geçersiz olur.
 * Geçersiz argümanda (z ya da fn NULL, ilk_ms 0) hiçbir şeyi değiştirmeden -1, başarıda 0 döner.
 *
 * Aynı tikte süresi dolan zamanlayıcılar zaman_kur ile kuruldukları sırayla çağrılır (önce kurulan
 * önce); periyodik bir zamanlayıcının kendi tekrarı sırasını değiştirmez, zaman_kur ile yeniden
 * kurulan zamanlayıcı ise en sona geçer.
 *
 * Hem ana akıştan hem geri çağırma işlevlerinin içinden (kendisi ya da başka zamanlayıcılar için)
 * çağrılabilir. Ana akıştan çağrıldığında kesmelerin açık/kapalı durumunu (PRIMASK) değiştirmeden
 * döner; kesmeler kapalıyken de çağrılabilir.
 */
int zaman_kur(zamanlayici_t *z, uint32_t ilk_ms, uint32_t periyot_ms, zaman_geri_t fn, void *baglam);

/*
 * Zamanlayıcıyı iptal eder; kurulu değilse ya da z NULL ise bir şey yapmaz. Geri çağırma işlevinin
 * içinden çağrılabilir: aynı tikte henüz çağrılmamış bir zamanlayıcı iptal edilirse o tikte de
 * çağrılmaz. PRIMASK kuralı zaman_kur ile aynıdır.
 */
void zaman_iptal(zamanlayici_t *z);

/* Zamanlayıcı kurulu mu (bir sonraki tetiklenmeyi bekliyor mu)? */
bool zaman_kurulu(const zamanlayici_t *z);

#endif
