#include "ota.hpp"

namespace ota {

Guncelleyici::Guncelleyici(std::uint32_t mevcut_surum, std::span<std::uint8_t> hedef)
    : mevcut_surum_(mevcut_surum), hedef_(hedef), durum_(Bosta{})
{
}

void Guncelleyici::isle(const Olay& olay)
{
    // TODO
    (void)olay;
}

const char* durum_adi(const Durum& d)
{
    // TODO
    (void)d;
    return "";
}

} // namespace ota
