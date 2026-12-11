#include "can_sinyal.hpp"

#include <cmath>
#include <limits>

namespace {

// Sinyalin bitlerini en anlamlıdan en az anlamlıya doğru sırayla verir. Geçersizse false.
bool bit_konumlari(const Sinyal& s, std::array<std::uint8_t, 64>& konum)
{
    if (s.uzunluk < 1u || s.uzunluk > 64u || s.baslangic_bit > 63u) {
        return false;
    }
    if (s.sira == BaytSirasi::Intel) {
        if (static_cast<unsigned>(s.baslangic_bit) + s.uzunluk > 64u) {
            return false;
        }
        for (unsigned i = 0; i < s.uzunluk; i++) {
            konum[i] = static_cast<std::uint8_t>(s.baslangic_bit + (s.uzunluk - 1u - i));
        }
        return true;
    }
    unsigned b = s.baslangic_bit;
    for (unsigned i = 0; i < s.uzunluk; i++) {
        if (b > 63u) {
            return false;
        }
        konum[i] = static_cast<std::uint8_t>(b);
        b = (b % 8u == 0u) ? b + 15u : b - 1u;
    }
    return true;
}

std::uint64_t maske(unsigned uzunluk)
{
    return (uzunluk >= 64u) ? ~0ull : ((1ull << uzunluk) - 1ull);
}

} // namespace

bool sinyal_gecerli(const Sinyal& s)
{
    std::array<std::uint8_t, 64> k{};
    return bit_konumlari(s, k);
}

std::uint64_t ham_oku(const CanVeri& veri, const Sinyal& s)
{
    std::array<std::uint8_t, 64> k{};
    if (!bit_konumlari(s, k)) {
        return 0;
    }
    std::uint64_t v = 0;
    for (unsigned i = 0; i < s.uzunluk; i++) {
        const unsigned p = k[i];
        v = (v << 1) | ((veri[p / 8u] >> (p % 8u)) & 1u);
    }
    return v;
}

bool ham_yaz(CanVeri& veri, const Sinyal& s, std::uint64_t ham)
{
    std::array<std::uint8_t, 64> k{};
    if (!bit_konumlari(s, k) || (ham & ~maske(s.uzunluk)) != 0u) {
        return false;
    }
    for (unsigned i = 0; i < s.uzunluk; i++) {
        const unsigned p = k[i];
        const unsigned bit = static_cast<unsigned>((ham >> (s.uzunluk - 1u - i)) & 1u);
        const std::uint8_t m = static_cast<std::uint8_t>(1u << (p % 8u));
        veri[p / 8u] = static_cast<std::uint8_t>(bit ? (veri[p / 8u] | m) : (veri[p / 8u] & ~m));
    }
    return true;
}

double fiziksel_oku(const CanVeri& veri, const Sinyal& s)
{
    const std::uint64_t ham = ham_oku(veri, s);
    double h;
    if (s.isaretli && s.uzunluk < 64u && ((ham >> (s.uzunluk - 1u)) & 1u)) {
        h = static_cast<double>(static_cast<std::int64_t>(ham | ~maske(s.uzunluk)));
    } else if (s.isaretli) {
        h = static_cast<double>(static_cast<std::int64_t>(ham));
    } else {
        h = static_cast<double>(ham);
    }
    return h * s.carpan + s.ofset;
}

bool fiziksel_yaz(CanVeri& veri, const Sinyal& s, double deger)
{
    if (!sinyal_gecerli(s) || s.carpan == 0.0 || !std::isfinite(deger)) {
        return false;
    }
    if (!(s.en_az == 0.0 && s.en_cok == 0.0) && (deger < s.en_az || deger > s.en_cok)) {
        return false;
    }
    const double oran = std::round((deger - s.ofset) / s.carpan);
    if (!(oran >= -9.2e18 && oran <= 9.2e18)) {
        return false;
    }
    const std::int64_t h = static_cast<std::int64_t>(oran);
    const unsigned L = s.uzunluk;
    if (s.isaretli) {
        const std::int64_t alt = (L >= 64u) ? std::numeric_limits<std::int64_t>::min() : -(std::int64_t{1} << (L - 1u));
        const std::int64_t ust = (L >= 64u) ? std::numeric_limits<std::int64_t>::max() : (std::int64_t{1} << (L - 1u)) - 1;
        if (h < alt || h > ust) {
            return false;
        }
        return ham_yaz(veri, s, static_cast<std::uint64_t>(h) & maske(L));
    }
    if (h < 0 || (L < 64u && static_cast<std::uint64_t>(h) > maske(L))) {
        return false;
    }
    return ham_yaz(veri, s, static_cast<std::uint64_t>(h));
}
