# Sunucu–İstemci Denemesi

Yonga'nın asıl kullanım biçimi şudur: bir bilgisayar **sunucu** olur, ekipteki diğer bilgisayarlar ona **istemci**
olarak bağlanır. Elimizde şimdilik tek bilgisayar olduğu için bu yapı gerçek iki bilgisayarla denenmedi.

Bu belge üç şeyi anlatır:

1. Tek bilgisayarda sunucu–istemci **benzetimi**: nasıl yapılır, 21.12.2026'da yapılan denemede ne bulundu, ne düzeltildi.
2. Tek bilgisayarın **deneyemeyeceği** şeyler.
3. İkinci bilgisayar (ya da sanal makine) gelince yapılacak **kabul testi** kontrol listesi.

Kurulumun kendisi [Kurulum Kılavuzu](KURULUM-KILAVUZU.md)'ndadır.

---

## 1. Tek bilgisayarda benzetim

### 1.1 Fikir

Bir bilgisayarın genellikle birden fazla IP adresi vardır:

- Yerel ağ adresi (Wi-Fi ya da Ethernet), örneğin `192.168.1.3`.
- Sanal ağ bağdaştırıcılarının adresleri. Hyper-V açıksa "vEthernet (Default Switch)" örneğin `172.24.0.1` adresini
  alır. VirtualBox ve VPN programları da böyle bağdaştırıcılar ekler.

Bilgisayar kendi adreslerinden birine bağlandığında, bağlantı **o adresten gelmiş** sayılır. Sunucu programı
`http://192.168.1.3:8850` adresine gelen isteği 192.168.1.3'ten, `http://172.24.0.1:8850` adresine geleni
172.24.0.1'den gelmiş görür. Böylece tek bilgisayarda "iki farklı bilgisayar" elde edilir:

| Bağlanılan adres | Sunucunun gördüğü IP | Benzetimdeki rolü |
|------------------|----------------------|-------------------|
| `http://localhost:8850` | 127.0.0.1 | Sunucunun kendisi (her zaman yönetici) |
| `http://192.168.1.3:8850` | 192.168.1.3 | İzinli ağdaki geliştirici bilgisayarı (kullanıcı) |
| `http://172.24.0.1:8850` | 172.24.0.1 | İzinsiz "başka bir bilgisayar"; sonra yönetici yapılır |

Bilgisayarın adreslerini görmek için komut isteminde `ipconfig` yazın ("IPv4 Adresi" satırları). Yalnızca tek adres
varsa, izinli/izinsiz farkını o adresi erişim listesinde açıp kapatarak deneyebilirsiniz.

İkinci fikir: sunucu ve istemci **ayrı klasörlere** ve **test portlarına** kurulur. Asıl kurulum (`C:\Yonga`, port 8780)
ve kullanıcının kendi ayarları (`%USERPROFILE%\.yonga`) değişmez.

### 1.2 Hazırlık

1. **Asıl sunucuyu durdurun.** İki model sunucusu aynı ekran kartına sığmaz.

   ```powershell
   C:\Yonga\yonga-kurulum hizmet-durdur
   ```

   Hizmetsiz kurulumda `yonga-sunucu.cmd` penceresini kapatın.

2. **Paketleri hazırlayın** (depodan):

   ```powershell
   C:\Yonga-Depo\kur.bat --yalniz-paket
   ```

   Paket: `C:\Yonga-Depo\dist\teslim\yonga-<sürüm>-win32-x64`. Aşağıda `<PAKET>` diye anılır.

3. **Deneme klasörü ve parola dosyası.** `C:\Yonga-Test` klasörünü oluşturun. İçine yalnızca bu deneme için
   uydurulmuş bir parola yazılmış `parola.txt` koyun. Asıl yönetici parolasını kullanmayın.

### 1.3 Deneme sunucusunu kurma

Modeller yeniden kopyalanmasın diye asıl kurulumun model klasörü gösterilir. Aynı dosyalar oradaysa kopyalanmaz.

```powershell
<PAKET>\kur.cmd --rol sunucu --hedef C:\Yonga-Test\sunucu --hizmet-yok --uyku-acik --port 8850 --motor-portu 8860 --model-klasoru C:\Yonga\modeller --parola-dosyasi C:\Yonga-Test\parola.txt --ag 192.168.1.0/24 --evet
```

| Seçenek | Neden |
|---------|-------|
| `--hizmet-yok` | Hizmet ve güvenlik duvarı kuralı eklenmez; yönetici hakkı gerekmez |
| `--uyku-acik` | Güç ayarlarına dokunulmaz |
| `--port 8850 --motor-portu 8860` | Asıl kurulumun portlarıyla (8780, 8800–8802) çakışmaz |
| `--ag 192.168.1.0/24` | Yerel ağ kullanıcı olarak izinli; sanal bağdaştırıcının adresi izinsiz kalır |

Sunucuyu başlatın ve pencereyi açık bırakın:

```powershell
C:\Yonga-Test\sunucu\yonga-sunucu.cmd
```

Pencerede şu satırlar görünmelidir: `Yönetici parolası belirlendi`, `İzinli ağ eklendi: 192.168.1.0/24`,
`motor router hazır`.

### 1.4 Deneme istemcisini kurma

Yeni bir komut istemi açın. `YONGA_HOME` değişkeni, istemcinin ayarlarını asıl `%USERPROFILE%\.yonga` yerine deneme
klasörüne yazdırır. Bu değişken yalnızca o pencerede geçerlidir:

```bat
set YONGA_HOME=C:\Yonga-Test\istemci-ayar
```

```powershell
<PAKET>\kur.cmd --rol istemci --hedef C:\Yonga-Test\istemci --sunucu http://192.168.1.3:8850 --path-yok --kisayol-yok --evet
```

`--path-yok` ve `--kisayol-yok`, asıl kurulumun `yonga` komutu ve Başlat menüsü kısayolu ile karışmaması içindir.
Bu pencerede istemci komutları tam yoluyla çağrılır: `C:\Yonga-Test\istemci\yonga.cmd`.

> İstemci güncellemesini de denemek isterseniz istemciyi bir **önceki sürümün** paketinden kurun. Sonra
> `yonga guncelle` ile sunucudaki sürüme geçmesini izleyin.

### 1.5 Ne denenir

Her satır için beklenen sonucu görüp işaretleyin. İstemci komutları 1.4'teki pencerede çalıştırılır.

**Bağlantı ve güncelleme (istemci penceresinde):**

- [ ] `C:\Yonga-Test\istemci\yonga.cmd --surum` → kurulu sürüm.
- [ ] `C:\Yonga-Test\istemci\yonga.cmd modeller` → sunucudaki modeller listelenir.
- [ ] `C:\Yonga-Test\istemci\yonga.cmd guncelle` → istemci eski sürümdeyse sunucunun sürümüne geçer. Yalnızca
      değişen dosyalar indirilir.

**Kodlama ajanı:**

- [ ] Örnek bir proje klasörüne geçip (`cd C:\Projeler\ornek`) Plan modunda bir soru:
      `C:\Yonga-Test\istemci\yonga.cmd "uart.c dosyasını incele, olası hataları listele" --mod plan --efor normal`.
      Dosyalar istemcide okunur, model sunucuda çalışır.
- [ ] `C:\Yonga-Test\istemci\yonga.cmd ui --port 8851` → ajan arayüzü 8851'de açılır (asıl kurulumun 8781'i ile
      çakışmaz). Bir klasör seçip kısa bir görev verin.

**Web ve erişim (tarayıcıda):**

- [ ] `http://172.24.0.1:8850` → "Bu bilgisayarın erişim izni yok", IP 172.24.0.1.
- [ ] `http://192.168.1.3:8850` → sohbet açılır. Sol altta "192.168.1.3 · kullanıcı" yazar, Yönetim bağlantısı yoktur.
      Adres çubuğuna `#/yonetim` eklenince "Yönetici erişimi yok" çıkar.
- [ ] `http://localhost:8850` → Yönetim → Erişim'de 172.24.0.1'i **Yönetici** rolüyle ekleyin.
- [ ] `http://172.24.0.1:8850` → Yönetim parola ister.
- [ ] Erişim listesinde 172.24.0.1 girişini kapatın → o adresten bağlanan tarayıcı ve istemci hemen reddedilir.
- [ ] İstemcinin sunucu adresini bilerek yanlış porta çevirin (`--sunucu http://192.168.1.3:8859`). Ajanın açık bir
      "ulaşılamıyor" iletisi verdiğini ve yaklaşık 2 dakika sonra durduğunu görün.
- [ ] Yönetim → Denetim'de bütün bu girişler, reddedilen bağlantılar ve erişim listesi değişiklikleri görünür.

### 1.6 Temizlik

1. Deneme sunucusunun penceresini kapatın (ya da `C:\Yonga-Test\sunucu\yonga-kurulum.cmd hizmet-durdur`).
2. Açık `yonga ui` penceresini kapatın.
3. `C:\Yonga-Test` klasörünü silin. Modeller `C:\Yonga\modeller`'de olduğu için silinmez.
4. Asıl sunucuyu başlatın: `C:\Yonga\yonga-kurulum hizmet-baslat` (hizmetsiz kurulumda `C:\Yonga\yonga-sunucu.cmd`).

## 2. 21.12.2026 denemesinin sonuçları

Deneme, RTX 4060 (8 GB) dizüstü bilgisayarda K0 katmanıyla (Qwen3.5-9B) yapıldı. Sunucu 0.6.2 sürümünden, istemci
0.6.1 sürümünden kuruldu. Sunucunun gördüğü adresler 127.0.0.1, 192.168.1.3 ve 172.24.0.1 idi.

| Deneme | Sonuç |
|--------|-------|
| Sunucu kurulumu (hizmetsiz, test portları, var olan model klasörü) | İlk denemede **hata**: "diskte yer yok" dedi (aşağıda 1. hata). Düzeltmeden sonra "7 dosya zaten vardı ve sağlamdı; kopyalanmadı." |
| Sunucunun açılışı | Parola ve izinli ağ uygulandı, model sunucuları tanımlandı, motorlar 2 sn'de hazır oldu |
| İstemci kurulumu (yönetici hakkı olmadan) | "Sunucuya ulaşıldı". Araç paketi (1 GB) kuruldu, sunucu adresi deneme profiline yazıldı |
| `yonga modeller` | Sunucudaki model listelendi |
| `yonga guncelle` | 0.6.1 → 0.6.2. Yalnızca 8 dosya sunucudan indirildi |
| Ajan, Plan modu, Normal efor | 40 sn, dosya istemcide okundu, model sunucuda çalıştı. **Yanıt yanlıştı:** halka tampondaki gerçek sınır hatasını "doğru" saydı. Bu bağlantının değil, 9B modelin zayıflığıdır. |
| `yonga ui` (port 8851), Plan + Hızlı | Dosyaları listeledi ve proje kurallarını 10 sn'de özetledi |
| İzinsiz IP (172.24.0.1), tarayıcı | "Bu bilgisayarın erişim izni yok", IP doğru gösterildi |
| İzinli ağ (192.168.1.3), tarayıcı | Hızlı efor sohbet 4 sn. Rol "kullanıcı", Yönetim bağlantısı yok, `#/yonetim` → "Yönetici erişimi yok" |
| 172.24.0.1'i yönetici yapma (sunucunun kendisinden) | Eklendi; o adresten Yönetim parola istedi |
| Kullanıcı yetkileri | Belge koleksiyonlarını listeleme ve görsel üretimi **açık**; koleksiyon oluşturma ve sunucu yönetimi **kapalı** (403); oturumsuz yönetici IP'si 401 |
| Bilgisayar adıyla bağlantı | Ad önce IPv6 adresine çözüldü, bağlantı IPv4'e düştü ve çalıştı. Sunucu 192.168.1.3'ü gördü |
| Erişimi kapatılmış IP'den ajan | İlk denemede ileti yanıltıcıydı (aşağıda 3. hata). Düzeltmeden sonra: "Gateway erişimi reddetti: Bu bilgisayarın (172.24.0.1) erişim izni yok. IP adresini yöneticiye iletin." |
| Yanlış porta bağlanan ajan | "Gateway'e ulaşılamıyor (…: ECONNREFUSED). Adresi ve portu denetleyin…". 7 deneme, 122 sn sonra durdu |
| Denetim kaydı | İstemci istekleri, reddedilen bağlantılar, erişim listesi değişiklikleri ve yönetici girişleri kaydedildi |

![İzinli ağdaki istemciden sohbet](img/istemci-sohbet.png)

![Kullanıcı rolündeki istemci Yönetim'e giremez](img/istemci-yonetim-yok.png)

### 2.1 Bulunan ve 0.6.2'de düzeltilen hatalar

1. **Disk denetimi gereksiz yere durduruyordu.** Model klasöründe aynı modeller zaten olsa bile kurulum, paketin
   tamamı kadar boş yer istiyordu. Örneğin 12.5 GB boş diskte "14.6 GB ister" deyip duruyordu. Artık yalnızca
   kopyalanacak dosyalar hesaba katılıyor.
2. **Hizmetsiz sunucu kurulumu istemci bilgisini vermiyordu.** Kurulum sonunda diğer bilgisayarların kullanacağı adres,
   istemci kurulum komutu ve "güvenlik duvarı kuralı eklenmedi" uyarısı yoktu. Eklendi.
3. **Ajanın bağlantı hata iletileri yanıltıcıydı.** İzinsiz bir bilgisayarda `yonga modeller` "ulaşılamıyor ya da
   sürümü eski" diyordu. Görev sırasında ise öneri iki kez yazılıyordu. Artık neden ayrı ayrı söyleniyor: izin yok,
   sunucuya ulaşılamıyor (adres/port/güvenlik duvarı) ya da adres geçersiz.
4. **Unutulan yönetici parolası için yol yoktu.** Kılavuz yazılırken fark edildi: tek çare veritabanını silmekti.
   `yonga-kurulum parola-sifirla` eklendi. Yalnızca sunucunun kendisinde çalışır ve denetim kaydına yazılır.
5. **Paketteki BENIOKU.txt eskimişti.** Var olmayan bir menü seçeneğini ve eski bir bayrağı gösteriyordu. Düzeltildi;
   kılavuzların yeri eklendi.

## 3. Tek bilgisayarın deneyemedikleri

Benzetim erişim denetimini, istemci kurulumunu, güncellemeyi ve ajanın uzaktaki modelle çalışmasını gerçekten
denedi. Ama şunlar ancak gerçek ikinci bir makineyle denenebilir:

| Konu | Neden tek bilgisayarda denenemez |
|------|---------------------------------|
| **Güvenlik duvarı** | Bilgisayarın kendi adresine giden trafik güvenlik duvarının gelen bağlantı kurallarına takılmaz. Kural eksik olsa bile benzetim çalışır. |
| **Gerçek ağ** | Ad çözümü (DNS), ağ gecikmesi, Wi-Fi kopmaları, farklı alt ağlar ve yönlendiriciler |
| **Hizmet ve açılış** | Sunucunun oturum açılmadan, NETWORK SERVICE hesabıyla açılışta başlaması. Yönetici hakkı ve yeniden başlatma ister. |
| **Ekransız çalışma** | Monitörsüz açılış, uyku ayarları, elektrik kesintisinden sonra kendiliğinden açılma |
| **Eşzamanlı kullanıcılar** | Farklı bilgisayarlardan aynı anda gelen istekler, sıra ve öncelik |
| **İstemci çeşitliliği** | Farklı Windows sürümleri, kısıtlı kullanıcı hesapları, kurumsal güvenlik yazılımları |

## 4. Kabul testi: iki bilgisayar

İkinci bir bilgisayar ya da sanal makine (bkz. [§5](#5-sanal-makineyle-ikinci-bilgisayar)) bulununca bu liste
uygulanır. Sunucu, hedef bilgisayara (RTX 4000 Ada, K1.5) asıl kurulumuyla, yani hizmet ve güvenlik duvarı kuralıyla
kurulur.

Her maddeyi denedikten sonra işaretleyin. Beklenen sonuç tutmazsa ekrandaki iletinin tam metnini ve saati not edin.

### 4.1 Kurulum

- [ ] Sunucu, yönetici izniyle hizmet olarak kuruldu. Kurulum sonunda istemci komutu yazdı.
- [ ] Güvenlik duvarı kuralı var. Sunucuda: `netsh advfirewall firewall show rule name=Yonga-Gateway`
- [ ] Uyku ve hazırda bekletme kapalı (Ayarlar → Sistem → Güç).
- [ ] İstemci, yönetici hakkı olmayan bir hesapla kuruldu. Kurulum "Sunucuya ulaşıldı" dedi.

### 4.2 Ağ

- [ ] İstemciden PowerShell'de: `Test-NetConnection YONGA-SUNUCU -Port 8780` → `TcpTestSucceeded : True`.
- [ ] Adla ve IP ile bağlantı ikisi de çalışıyor. Adla çalışmıyorsa istemcide IP kullanılıyor.
- [ ] Sunucuda güvenlik duvarı kuralını geçici olarak kapatın: istemcide "ulaşılamıyor (… zaman aşımı)" iletisi
      çıkar. Kuralı yeniden açın.

### 4.3 Erişim

- [ ] İzinli ağdaki istemci: sohbet çalışıyor, rol "kullanıcı", Yönetim bağlantısı yok.
- [ ] Listede olmayan bir bilgisayar: tarayıcıda izin yok sayfası (doğru IP ile), ajanda "erişimi reddetti" iletisi.
- [ ] Bir istemci Yönetici yapıldı: Yönetim parola istiyor, girişten sonra açılıyor.
- [ ] Erişim girişi kapatıldı: o bilgisayar hemen reddediliyor.
- [ ] Denetim kaydında bütün bu işlemler görünüyor.

### 4.4 Hizmet ve ekransız çalışma

- [ ] Sunucuyu yeniden başlatın ve **oturum açmayın**. İstemciden sohbet kaç dakika sonra çalışıyor? Süreyi not edin.
- [ ] Monitörü çıkarıp aynı denemeyi yapın.
- [ ] Elektrik kablosunu çekip takın. BIOS ayarı doğruysa sunucu kendiliğinden açılır ve hizmet başlar.
- [ ] İstemciden Yönetim → Sunucu: ekran kartı, sıcaklık ve motorlar görünüyor. Bir motoru web'den yeniden başlatın.

### 4.5 Eşzamanlı kullanım

- [ ] İki istemciden aynı anda Normal efor sohbet: ikisi de yanıt alıyor, biri sırada bekleyebilir.
- [ ] Birinci istemcide arka plan işi (`yonga is baslat "…" --efor derin --sure 1sa`) sürerken ikinci istemcide sohbet:
      sohbet yanıtı arka plan işini beklemiyor.
- [ ] İki istemcide aynı anda kodlama ajanı: her biri kendi proje klasöründe çalışıyor.

### 4.6 Kesintiye dayanıklılık

- [ ] Ajan bir görevdeyken istemcinin ağ kablosunu 30 sn çekin: ajan yeniden deneyip sürüyor.
- [ ] 3 dakika çekili bırakın: ajan yaklaşık 2 dakika sonra duruyor. Kablo takılınca `yonga --devam` ile sürüyor.
- [ ] Sohbet sürerken sunucu programını Yönetim → Sunucu'dan yeniden başlatın: sohbet hata gösteriyor, **Yeniden
      üret** çalışıyor.
- [ ] Arka plan işi sürerken sunucuyu yeniden başlatın: iş 30 dakikaya kadar bekliyor ve sunucu dönünce sürüyor.

### 4.7 Güncelleme ve yedek

- [ ] Sunucu yeni bir paketle güncellendi. İstemcide `yonga` açılışında "Yeni sürüm var" uyarısı çıktı.
- [ ] `yonga guncelle` yalnızca değişen dosyaları indirdi. İstemci ve sunucu sürümleri aynı.
- [ ] Sunucuda `yonga-kurulum geri-al` çalışıyor, sonra yeniden güncellenebiliyor.
- [ ] Yönetim → Sistem → **Şimdi yedekle**. Yedekten geri yükleme ([Kurulum Kılavuzu §12.3](KURULUM-KILAVUZU.md#123-yedekten-geri-yükleme))
      sonrasında sohbetler yerinde.

### 4.8 Ölçüm (kayda geçirin)

| Ölçüm | Sunucunun kendisinden | İstemciden |
|-------|----------------------|------------|
| Hızlı efor, kısa soru: ilk kelimeye kadar süre | | |
| Normal efor, kod açıklama: toplam süre | | |
| Ajan, Plan modu, aynı görev: toplam süre | | |
| Açılıştan ilk yanıta kadar süre (oturum açmadan) | — | |

İstemciden ölçülen süreler sunucudakine çok yakın olmalıdır. Ağın payı milisaniyeler düzeyindedir. Fark büyükse
ağı inceleyin.

## 5. Sanal makineyle ikinci bilgisayar

Gerçek ikinci bilgisayar yoksa sanal makine, ağ açısından **ayrı bir makine** gibi davranır. Bağlantı sanal ağ
bağdaştırıcısından geldiği için güvenlik duvarı kuralları da işin içine girer. Yani 3. bölümdeki ilk eksik kapanır.

> Bu bölümdeki yollar bu bilgisayarda henüz denenmedi. Etkinleştirmek yönetici hakkı ve yeniden başlatma ister.

### 5.1 Windows Sandbox (en kolay yol)

Windows 11 Pro'da bulunan, her açılışta tertemiz bir Windows'tur. Kapatınca her şey silinir. Bu da istemci kurulumunu
tekrar tekrar sıfırdan denemek için idealdir.

1. Etkinleştirme (yönetici, bir kez): Başlat → "Windows özelliklerini aç veya kapat" → **Windows Korumalı Alanı**
   (Windows Sandbox) → Tamam → yeniden başlatın.
2. Teslim klasörünü salt okunur olarak paylaşan bir yapılandırma dosyası oluşturun, örneğin
   `C:\Yonga-Test\istemci.wsb`:

   ```xml
   <Configuration>
     <MappedFolders>
       <MappedFolder>
         <HostFolder>C:\Yonga-Depo\dist\teslim</HostFolder>
         <SandboxFolder>C:\teslim</SandboxFolder>
         <ReadOnly>true</ReadOnly>
       </MappedFolder>
     </MappedFolders>
     <Networking>Enable</Networking>
   </Configuration>
   ```

3. Dosyaya çift tıklayın. Açılan Sandbox'ta komut istemini açıp `ipconfig` yazın. **Varsayılan Ağ Geçidi** genellikle
   ana bilgisayarın sanal ağ adresidir, örneğin `172.24.0.1`. Bu adresle bağlantıyı deneyin:

   ```powershell
   Test-NetConnection 172.24.0.1 -Port 8780
   ```

4. Sunucu tarafında, Sandbox'ın **kendi** IP adresini (Sandbox içindeki `ipconfig` → IPv4 Adresi) Yönetim →
   Erişim'e ekleyin. Sanal ağ her açılışta adres değiştirebileceği için o ağın tamamını eklemek daha kolaydır.
   Örneğin `172.24.0.0/20`. Denemeden sonra bu girişi silin.
5. Sandbox içinde istemciyi kurun:

   ```powershell
   C:\teslim\yonga-0.6.2-win32-x64\kur.cmd --rol istemci --sunucu http://172.24.0.1:8780 --evet
   ```

6. 4.1–4.3 ve 4.6'daki istemci maddelerini uygulayın.

Sunucu hizmetsiz kurulmuşsa güvenlik duvarı kuralı yoktur ve Sandbox'tan bağlantı **zaman aşımına** uğrar. Bu
beklenen sonuçtur ve kuralın gerekli olduğunu gösterir. Kuralı `yonga-kurulum hizmet-kur` ekler. Bir istisna:
Windows daha önce "bu uygulamanın ağ erişimi" sorusunu sorduysa ve izin verildiyse, Node.js için ayrı bir izin
kuralı oluşmuştur ve bağlantı kuralsız da çalışabilir. Denemeden önce Windows Güvenlik Duvarı → Gelişmiş ayarlar →
Gelen kuralları'nda "Node.js" adlı kural olup olmadığına bakın.

### 5.2 Hyper-V sanal makinesi

Uzun süre duracak bir ikinci makine gerekiyorsa (örneğin günlerce süren eşzamanlı kullanım denemesi) Hyper-V ile tam
bir Windows sanal makinesi kurulabilir. Bu bilgisayarda Hyper-V'nin sanal ağ bağdaştırıcısı zaten var. Gerekenler:

- Windows kurulum ISO'su ve lisans (ya da değerlendirme sürümü).
- Yaklaşık 40 GB disk ve 4 GB RAM.
- Sanal makineyi "Default Switch" ağına bağlayın. Erişim listesi ve güvenlik duvarı için 5.1'deki notlar aynen geçerlidir.

Ekran kartı sanal makineye verilmez, ama gerekmez: sanal makine istemcidir, modeller ana bilgisayarda çalışır.
