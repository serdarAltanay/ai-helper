#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>

#include "donanim.hpp"

struct Olcum {
    float deger;
    bool gecerli;
};

class Sensor {
public:
    virtual ~Sensor() = default;

    // Bir ham değer okur; geçersizse {0, false}, değilse {(donustur(ham) - ofset) * kazanc, true}.
    Olcum olc();
    void kalibre_et(float ofset, float kazanc);
    std::uint32_t olcum_sayisi() const { return olcum_sayisi_; }
    std::uint32_t hata_sayisi() const { return hata_sayisi_; }
    virtual const char* ad() const = 0;

protected:
    virtual std::int32_t ham_oku() = 0;
    virtual bool gecerli_mi(std::int32_t ham) const;
    virtual float donustur(std::int32_t ham) const = 0;

private:
    float ofset_ = 0.0f;
    float kazanc_ = 1.0f;
    std::uint32_t olcum_sayisi_ = 0;
    std::uint32_t hata_sayisi_ = 0;
};

// 12 bit ADC, 10k seri dirençli 10k NTC (B = 3950). Sonuç °C.
class NtcSensoru : public Sensor {
public:
    explicit NtcSensoru(AdcKanali& adc) : adc_(adc) {}
    const char* ad() const override { return "ntc"; }

protected:
    std::int32_t ham_oku() override;
    bool gecerli_mi(std::int32_t ham) const override;
    float donustur(std::int32_t ham) const override;

private:
    AdcKanali& adc_;
};

// 24 bit ikiye tümleyen ham değer; 0x800000 sensör hata kodudur. Sonuç kPa.
class BasincSensoru : public Sensor {
public:
    explicit BasincSensoru(AdcKanali& adc) : adc_(adc) {}
    const char* ad() const override { return "basinc"; }

protected:
    std::int32_t ham_oku() override;
    bool gecerli_mi(std::int32_t ham) const override;
    float donustur(std::int32_t ham) const override;

private:
    AdcKanali& adc_;
};

// 16 bit işaretli şönt ölçümü. Sonuç mA.
class AkimSensoru : public Sensor {
public:
    explicit AkimSensoru(AdcKanali& adc) : adc_(adc) {}
    const char* ad() const override { return "akim"; }

protected:
    std::int32_t ham_oku() override;
    float donustur(std::int32_t ham) const override;

private:
    AdcKanali& adc_;
};

// n ölçüm alır; geçerli olanların ortalaması. Hiç geçerli ölçüm yoksa boş.
std::optional<float> ortalama(Sensor& s, int n);

// Her sensörden, dizideki sırayla, birer ölçüm alır.
void tumunu_olc(Sensor* const* sensorler, std::size_t adet, Olcum* sonuclar);
