// can_sinyal.hpp - DBC tarzı CAN sinyali paketleme/açma (8 baytlık klasik CAN verisi).
#pragma once

#include <array>
#include <cstdint>

enum class BaytSirasi { Intel, Motorola };

struct Sinyal {
    std::uint8_t baslangic_bit; // DBC başlangıç biti (bit numarası = bayt*8 + bayt içi bit, bit 0 = LSB)
    std::uint8_t uzunluk;       // 1..64
    BaytSirasi sira;
    bool isaretli;              // ikiye tümleyen
    double carpan;              // fiziksel = ham * carpan + ofset
    double ofset;
    double en_az;               // en_az == en_cok == 0 ise fiziksel sınır yok
    double en_cok;
};

using CanVeri = std::array<std::uint8_t, 8>;

bool sinyal_gecerli(const Sinyal& s);

// Sinyalin ham bitlerini işaretsiz olarak döndürür (sinyal geçersizse 0).
std::uint64_t ham_oku(const CanVeri& veri, const Sinyal& s);

// ham'ı sinyalin bitlerine yazar, diğer bitlere dokunmaz. Sinyal geçersizse ya da ham uzunluğa sığmazsa
// false döndürür ve veriyi değiştirmez.
bool ham_yaz(CanVeri& veri, const Sinyal& s, std::uint64_t ham);

// Fiziksel değer (işaretli sinyallerde ham değer ikiye tümleyen olarak yorumlanır).
double fiziksel_oku(const CanVeri& veri, const Sinyal& s);

// Fiziksel değeri yazar. Başarısızlıkta false döndürür ve veriyi değiştirmez.
bool fiziksel_yaz(CanVeri& veri, const Sinyal& s, double deger);
