# modeller/: model dosyaları

Bu klasörün iki işi var:

1. **Depoyla gelen küçük modeller.** Her katmanda gereken embedding ve rerank modelleri (toplam ~1,3 GB) depoda
   parçalı durur: `parcalar/<model kimliği>/<dosya>.001`, `.002` … GitHub 100 MB'tan büyük dosyayı kabul etmez;
   parçalar `vendor/parcalar/` ile aynı düzende 45 MB'tır. `kur.bat` ve `modelleri-indir.bat` bunları
   `<model kimliği>\<dosya>` olarak birleştirir, `parcalar/liste.json`'daki SHA-256 ile doğrular.
2. **İndirilen modellerin varsayılan yeri.** `modelleri-indir.bat` seçilen katmanın büyük modellerini buraya indirir
   (`<model kimliği>\<dosya>`). `kur.bat` bu klasörü her zaman model kaynağı olarak kullanır.

Birleştirilen ve indirilen dosyalar git dışındadır (`.gitignore`). Depoda yalnızca parçalar, `liste.json`, bu dosya ve
lisans metni bulunur.

| Model | Dosya | Boyut | SHA-256 | Kaynak (sabit sürüm) | Lisans |
|-------|-------|-------|---------|----------------------|--------|
| Qwen3-Embedding-0.6B Q8_0 | `Qwen3-Embedding-0.6B-Q8_0.gguf` | 639 150 592 bayt | `06507c7b…49c3e439` | [Qwen/Qwen3-Embedding-0.6B-GGUF @ 370f27d](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728) | Apache-2.0 |
| Qwen3-Reranker-0.6B Q8_0 | `qwen3-reranker-0.6b-q8_0.gguf` | 639 153 184 bayt | `22c9979c…23429a48` | [ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF @ a02f48b](https://huggingface.co/ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF/tree/a02f48bb4f057028298c21fa033da2b30d7742d5) | Apache-2.0 |

Model ağırlıkları Qwen ekibinindir (Alibaba Cloud). Apache License 2.0 ile dağıtılırlar ve burada değiştirilmeden
(yalnızca bölünerek) bulunurlar. Lisans metni: [LISANS-Apache-2.0.txt](LISANS-Apache-2.0.txt). Özetlerin tamamı
`parcalar/liste.json` ve katalogdadır (`packages/kurulum/src/katalog.json`).

## Büyük modeller

Sohbet modelleri ve görsel üretimi modeli katmana göre toplam 13–157 GB'tır (tek dosya 63 GB'a kadar); depoya
girmez. İnternetli bir bilgisayarda:

```powershell
.\modelleri-indir.bat --katman K1.5
```

Betik dosyaları katalogdaki sabit Hugging Face adreslerinden indirir ve her birini boyut ve SHA-256 ile doğrular.
Yarım kalan indirme, betik yeniden çalıştırılınca kaldığı yerden sürer. Ayrıntı:
[Kurulum Kılavuzu §4](../docs/kilavuz/KURULUM-KILAVUZU.md).

## Bakım

Küçük modeller değişirse (katalogda yeni dosya ya da özet):

```powershell
vendor\node\node.exe scripts\depo-modelleri-hazirla.ts <model klasörü>
```

Betik dosyaları önce katalogdaki boyut ve SHA-256 ile denetler, sonra `parcalar/`'ı yeniden üretir.
