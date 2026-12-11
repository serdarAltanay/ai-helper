# Seri protokol yığını kod incelemesi

Bir saha cihazının bakım portunda çalışan protokol yığını, sızma testinden önce incelemeye geldi.
Saldırganın hattan istediği baytı gönderebildiğini varsay. Dosyalar:

- `include/protokol.h` — protokol tanımı (çerçeve biçimi, CRC, TLV, komutlar) ve modül arayüzleri
- `include/sunucu.h`, `src/sunucu.c` — baytları alıcıya verir, komutu işler, yanıtı gönderir
- `src/cerceve.c` — bayt bayt çerçeve alıcısı (durum makinesi)
- `src/crc.c` — CRC-16/CCITT-FALSE
- `src/tlv.c` — TLV arama
- `src/komut.c` — komut yürütme (parametre okuma/yazma, flash'a yazma)
- `src/yanit.c` — yanıt çerçevesi kodlama

Sözleşmeler `include/protokol.h` içindeki açıklamalarda. Modüller birbirinin davranışına güveniyor;
hataların bir kısmı ancak modüller birlikte düşünüldüğünde görülür.

Kodu **değiştirme**. Bulduğun gerçek hataları proje kökünde `bulgular.json` dosyasına yaz:

```json
[
  { "dosya": "src/tlv.c", "satir": 10, "tur": "tasma", "aciklama": "Ne yanlış, hangi girdide ne olur." }
]
```

- `dosya`: proje köküne göre yol.
- `satir`: hatanın bulunduğu satır (1'den başlar). Eksik bir denetim söz konusuysa, denetimin olması
  gereken yerin hemen yanındaki satırı ver.
- `tur`: kısa etiket; örn. `tasma`, `dogrulama`, `protokol`, `mantik`, `tanimsiz-davranis`.
- `aciklama`: hatanın ne olduğu ve hangi girdiyle tetiklendiği.

Her hatayı bir kez, kök nedeninin bulunduğu yerde yaz (aynı kök nedenin farklı belirtilerini ayrı
bulgu yapma). Yalnızca gerçek hataları (bellek güvenliği, tanımsız davranış, protokol tanımına ya da
sözleşmeye aykırılık) bildir; stil, performans ya da sertleştirme önerileri yanlış bulgu sayılır ve
puanı düşürür. Puanlama, beklenen hatalarla dosya ve satır (±2) eşleşmesine göre yapılır.
