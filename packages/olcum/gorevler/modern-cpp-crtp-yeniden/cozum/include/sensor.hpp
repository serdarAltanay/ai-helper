#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>

#include "donanim.hpp"

struct Olcum {
    float deger;
    bool gecerli;
};

// Statik çok biçimli sensör tabanı. Türemiş sınıf şunları sağlar:
//   std::int32_t ham_oku();
//   float donustur(std::int32_t ham) const;
//   bool gecerli_mi(std::int32_t ham) const;   // isteğe bağlı; yoksa her ham değer geçerlidir
// Kancalar türemiş sınıfta özel olabilir; o durumda SensorTabani<Turemis> arkadaş yapılmalıdır.
template <class Turemis>
class SensorTabani {
public:
    // Bir ham değer okur; geçersizse {0, false}, değilse {(donustur(ham) - ofset) * kazanc, true}.
    Olcum olc()
    {
        ++olcum_sayisi_;
        Turemis& t = static_cast<Turemis&>(*this);
        const std::int32_t ham = t.ham_oku();
        if (!t.gecerli_mi(ham)) {
            ++hata_sayisi_;
            return {0.0f, false};
        }
        return {(t.donustur(ham) - ofset_) * kazanc_, true};
    }

    void kalibre_et(float ofset, float kazanc)
    {
        ofset_ = ofset;
        kazanc_ = kazanc;
    }

    std::uint32_t olcum_sayisi() const { return olcum_sayisi_; }
    std::uint32_t hata_sayisi() const { return hata_sayisi_; }

protected:
    SensorTabani() = default;

    bool gecerli_mi(std::int32_t) const { return true; }

private:
    float ofset_ = 0.0f;
    float kazanc_ = 1.0f;
    std::uint32_t olcum_sayisi_ = 0;
    std::uint32_t hata_sayisi_ = 0;
};

// 12 bit ADC, 10k seri dirençli 10k NTC (B = 3950). Sonuç °C.
class NtcSensoru : public SensorTabani<NtcSensoru> {
public:
    explicit NtcSensoru(AdcKanali& adc) : adc_(adc) {}
    const char* ad() const { return "ntc"; }

private:
    friend class SensorTabani<NtcSensoru>;
    std::int32_t ham_oku();
    bool gecerli_mi(std::int32_t ham) const;
    float donustur(std::int32_t ham) const;

    AdcKanali& adc_;
};

// 24 bit ikiye tümleyen ham değer; 0x800000 sensör hata kodudur. Sonuç kPa.
class BasincSensoru : public SensorTabani<BasincSensoru> {
public:
    explicit BasincSensoru(AdcKanali& adc) : adc_(adc) {}
    const char* ad() const { return "basinc"; }

private:
    friend class SensorTabani<BasincSensoru>;
    std::int32_t ham_oku();
    bool gecerli_mi(std::int32_t ham) const;
    float donustur(std::int32_t ham) const;

    AdcKanali& adc_;
};

// 16 bit işaretli şönt ölçümü. Sonuç mA.
class AkimSensoru : public SensorTabani<AkimSensoru> {
public:
    explicit AkimSensoru(AdcKanali& adc) : adc_(adc) {}
    const char* ad() const { return "akim"; }

private:
    friend class SensorTabani<AkimSensoru>;
    std::int32_t ham_oku();
    float donustur(std::int32_t ham) const;

    AdcKanali& adc_;
};

// n ölçüm alır; geçerli olanların ortalaması. Hiç geçerli ölçüm yoksa boş.
template <class T>
std::optional<float> ortalama(SensorTabani<T>& s, int n)
{
    float toplam = 0.0f;
    int gecerli = 0;
    for (int i = 0; i < n; ++i) {
        const Olcum o = s.olc();
        if (o.gecerli) {
            toplam += o.deger;
            ++gecerli;
        }
    }
    if (gecerli == 0) {
        return std::nullopt;
    }
    return toplam / static_cast<float>(gecerli);
}

// Her sensörden, argüman sırasıyla (soldan sağa), birer ölçüm alır.
template <class... S>
std::array<Olcum, sizeof...(S)> tumunu_olc(S&... sensorler)
{
    return {sensorler.olc()...};
}
