#ifndef GECIT_H
#define GECIT_H

/*
 * Ağ geçidi uygulaması.
 *  - Her GECIT_ORNEK_PERIYOT_MS'de sensör ve pil gerilimi örneklenir.
 *  - Her ayarlar_al()->telemetri_ms'de, o döneme ait örneklerin özeti bir telemetri çerçevesiyle
 *    gönderilir (zaman_ms = gönderim anı, sira her telemetride bir artar) ve dönem sıfırlanır.
 *  - Alınan komut çerçeveleri işlenip yanıtlanır; telemetri aralığı değişirse yeni aralık o andan
 *    itibaren geçerli olur.
 * Aynı anda düşen görevlerde örnekleme telemetriden önce çalışır.
 */

void gecit_baslat(void);

/* Ana döngünün bir turu: alınan baytlar/komutlar, zamanı gelen görevler, UART gönderimi. */
void gecit_adim(void);

#endif
