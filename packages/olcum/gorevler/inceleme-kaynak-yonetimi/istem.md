# Ağ geçidi modülü kod incelemesi (C++20)

Linux tabanlı bir saha ağ geçidinde çalışan cihaz yönetim modülü sürüm öncesi incelemeye geldi:

- `include/tampon.hpp` — tek sahipli bayt tamponu
- `include/kanal.hpp`, `src/kanal.cpp` — ölçüm kanalı (halka tampon, ağırlıklı ortalama, medyan)
- `include/cihaz.hpp`, `src/cihaz.cpp` — cihaz, oturumlar ve kanallar
- `include/kayit.hpp`, `src/kayit.cpp` — arka plan iş parçacıklı kayıt servisi

Sözleşmeler başlık dosyalarındaki açıklamalarda. Kod uyarısız derleniyor ama sahada çökme, bellek
artışı ve ara sıra bozuk kayıt görülüyor. Ekip özellikle kaynak sahipliği, nesne ömrü ve iş parçacığı
güvenliği konusunda görüş istiyor.

Kodu **değiştirme**. Bulduğun gerçek hataları proje kökünde `bulgular.json` dosyasına yaz:

```json
[
  { "dosya": "src/kanal.cpp", "satir": 12, "tur": "bellek", "aciklama": "Ne yanlış, hangi durumda ne olur." }
]
```

- `dosya`: proje köküne göre yol.
- `satir`: hatanın bulunduğu satır (1'den başlar). Eksik bir işlem söz konusuysa, eksikliğin olması
  gereken yerin hemen yanındaki satırı ver.
- `tur`: kısa etiket; örn. `bellek`, `kaynak`, `eszamanlilik`, `omur`, `mantik`, `tanimsiz-davranis`.
- `aciklama`: hatanın ne olduğu ve hangi koşulda ortaya çıktığı.

Her hatayı bir kez, kök nedeninin bulunduğu yerde yaz. Yalnızca gerçek hataları (yanlış davranış,
tanımsız davranış, sızıntı, sözleşmeye aykırılık) bildir; stil, performans ya da "şöyle daha iyi olur"
önerileri yanlış bulgu sayılır ve puanı düşürür. Puanlama, beklenen hatalarla dosya ve satır (±2)
eşleşmesine göre yapılır.
