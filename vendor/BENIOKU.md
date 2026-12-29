# vendor/ — depoyla gelen bağımlılıklar

Depo, internetsiz bir bilgisayara kopyalanıp `kur.bat` ile kurulabilsin diye çalışma anı ve kurulum
bağımlılıklarının hepsini taşır. Hedef bilgisayarda Node, npm, Visual Studio ya da internet gerekmez.
Depoda olmayan tek şey büyük model dosyalarıdır (GGUF, dosya başına 63 GB'a kadar). Onlar internetli bir bilgisayarda
`modelleri-indir.bat` ile indirilir ve `kur.bat --model-yolu <klasör>` ile verilir ya da deponun `modeller\` klasörüne
konur (git dışındadır). İki küçük model (embedding, rerank) bu klasördeki gibi parçalara bölünmüş olarak depodadır:
[modeller/BENIOKU.md](../modeller/BENIOKU.md).

| Klasör | İçerik | Sürüm | Kaynak | Lisans |
|--------|--------|-------|--------|--------|
| `node/` | Node.js (node.exe, npm, npx) | 24.11.1 win-x64 | nodejs.org | MIT (+ `node/LICENSE`) |
| `npm.tar` | `package-lock.json`'daki 115 paketin npm önbelleği (tek arşiv; aşağıda) | kilit dosyasıyla aynı | registry.npmjs.org | her paketin kendi lisansı (`app\node_modules\<paket>\LICENSE`) |
| `motor/llama.cpp-b13007/` | llama-server ve CUDA kitaplıkları (cudart, cublas, cublasLt) | b13007, CUDA 12.4 | github.com/ggml-org/llama.cpp sürümleri | MIT; CUDA kitaplıkları NVIDIA CUDA EULA (uygulamayla dağıtılabilir) |
| `motor/sd.cpp-master-1278-f5917dd/` | Görsel üretimi: sd-cli ve ggml/Vulkan kitaplıkları (motor paketinde `motor\gorsel\`) | master-1278-f5917dd, Vulkan | github.com/leejet/stable-diffusion.cpp sürümleri | MIT (+ yanındaki `*.txt` lisansları) |
| `motor/vc-crt/` | VC++ çalışma zamanı DLL'leri (motorun yanına yerel kopya) | 14.50 | Visual Studio `VC\Redist` | Microsoft, uygulamayla dağıtılabilir |
| `bagimliliklar/` | `vc_redist.x64.exe` | 14.50 | Visual Studio `VC\Redist` | Microsoft, uygulamayla dağıtılabilir |
| `araclar/llvm/` | clang, clang++, lld, clang-tidy, clangd | 20.1.8 (Visual Studio 2026) | llvm.org | Apache-2.0 (LLVM istisnasıyla) |
| `araclar/cmake/`, `araclar/ninja/` | CMake, Ninja | 4.1.1, 1.12.1 | Visual Studio | BSD-3, Apache-2.0 |
| `araclar/cppcheck/` | cppcheck (+ MISRA eklentisi) | 2.22.0 | cppcheck.sourceforge.io | GPL-3.0 (kaynak: github.com/danmar/cppcheck, etiket 2.22.0) |
| `araclar/python/` | Python (yalnızca standart kitaplık; cppcheck MISRA eklentisi için) | 3.14.0 | python.org | PSF |
| `araclar/qemu/` | qemu-system-arm/aarch64/riscv32/riscv64, qemu-img | 11.1.0 | qemu.weilnetz.de (Windows derlemesi) | GPL-2.0 (kaynak: gitlab.com/qemu-project/qemu, etiket v11.1.0) |

Sürümler `surumler.json`'da. QEMU'dan yalnızca Arm ve RISC-V sistemleri alınır (ajanın simülasyonu
`qemu-system-arm` kullanır); diğer mimariler, PC/UEFI firmware'i ve belgeler atılmıştır.

## Büyük dosyalar: `parcalar/`

GitHub 100 MB'tan büyük dosyayı kabul etmez (50 MB'ta uyarır). 45 MB'tan büyük dosyalar (node.exe, ggml-cuda.dll,
cublasLt64_12.dll, clang.exe …) `parcalar/<yol>.001`, `.002` … olarak bölünmüştür:

- `kur.bat` önce `parcalar\birlestir.cmd`'yi çalıştırır. Bu betik Node'suz (`copy /b`) birleştirir; boyutu doğru olan
  dosyayı atlar, yarım kalanı yeniden birleştirir.
- Sonra `scripts\kur.ts` her dosyayı `parcalar\liste.json`'daki SHA-256 ile doğrular.
- Birleştirilmiş dosyalar git dışındadır (`.gitignore`'daki vendor bloğu).

npm önbelleği klasör olarak değil `npm.tar` arşivi olarak durur: önbellek dosya adları 124 karakterlik özetlerdir ve
klasör hâlinde depo uzun bir yola klonlanınca Windows'un 260 karakter yol sınırını aşar. `kur.ts` arşivi geçici bir
klasöre açar (Node ile gelen npm'in tar modülüyle; ek araç gerekmez), `npm ci --offline` oradan kurar.

## Tek rollü dallar: `client` ve `server`

`client` dalında motor ve modeller, `server` dalında derleme/analiz araçları yoktur. Dalın rolü `surumler.json`
içindeki `rol` alanındadır; `kur.bat`, paket ve sihirbaz onu okur. Bütün rolleri taşıyan daldaki bir değişiklik (yeni
uygulama sürümü ya da yeni bağımlılık) bu dallara şöyle taşınır:

```powershell
git checkout client
git merge --no-commit main
node scripts/dal-hazirla.ts --rol istemci
```

`server` için `git merge --no-commit modeller-elle` ve `--rol sunucu`. Betik kullanılmayan bağımlılıkları yeniden
çıkarır, `liste.json`, `birlestir.cmd`, `surumler.json` ve `.gitignore` bloğunu yazar. Çakışma çıkarsa önce onu çözün,
sonra betiği çalıştırın. `tek-rol.test.ts` dalın tutarlılığını denetler.

## Güncelleme (geliştirme bilgisayarında, internet gerekir)

Bir bağımlılığın sürümü değişince (yeni llama.cpp, Node, araçlar) ya da `package-lock.json` değişince:

```powershell
node scripts/vendor-hazirla.ts --llama D:\hazirlik\llama-b13007-bin-win-cuda-12.4-x64 --llama-surum b13007 --cuda 12.4 --araclar D:\hazirlik\araclar --araclar-surum 2026.12.15 --sd D:\hazirlik\sd-master-f5917dd-bin-win-vulkan-x64 --sd-surum master-1278-f5917dd
```

- `--sd`: görsel üretimi için stable-diffusion.cpp Vulkan yayını (`sd-master-<commit>-bin-win-vulkan-x64.zip` açılmış
  hâli). Vulkan derlemesi seçildi: CUDA DLL'leri gerektirmez (~90 MB), NVIDIA/AMD/Intel GPU'da çalışır. `sd-server`
  ve başlatma betikleri alınmaz. Verilmezse görsel üretimi motor paketine girmez (sohbet etkilenmez).

- `--node` verilmezse betiği çalıştıran Node kopyalanır (Node 24 olmalı).
- `--crt` ve `--vc-redist` verilmezse bu bilgisayardaki Visual Studio'dan alınır.
- `--npm-yok`: `npm.tar`'ı yenileme (yalnızca `package-lock.json` değişmediyse).
- `--npm-onbellek <klasör>`: `npm.tar`'ı indirmeden, var olan bir npm önbelleğinden üret.
- Araç klasörünün düzeni: `llvm\bin`, `cmake\bin`, `ninja`, `cppcheck`, `python`, `qemu`
  ([KURULUM.md §2.4](../docs/KURULUM.md)).

Betik `vendor/`'u yeniden yazar, büyük dosyaları böler, `liste.json`, `birlestir.cmd`, `surumler.json` ve `.gitignore`
bloğunu üretir. Ardından temiz bir klonda `kur.bat` ile deneyin, sonra commit edin. Bir commit'te 2 GB'tan fazla
yeni veri olmasın (GitHub'ın push sınırı); büyükse klasör klasör ayrı commit'lerle gönderin.
