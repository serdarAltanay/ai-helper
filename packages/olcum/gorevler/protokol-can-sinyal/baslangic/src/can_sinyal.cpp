#include "can_sinyal.hpp"

bool sinyal_gecerli(const Sinyal& s)
{
    (void)s;
    return false; // TODO
}

std::uint64_t ham_oku(const CanVeri& veri, const Sinyal& s)
{
    (void)veri;
    (void)s;
    return 0; // TODO
}

bool ham_yaz(CanVeri& veri, const Sinyal& s, std::uint64_t ham)
{
    (void)veri;
    (void)s;
    (void)ham;
    return false; // TODO
}

double fiziksel_oku(const CanVeri& veri, const Sinyal& s)
{
    (void)veri;
    (void)s;
    return 0.0; // TODO
}

bool fiziksel_yaz(CanVeri& veri, const Sinyal& s, double deger)
{
    (void)veri;
    (void)s;
    (void)deger;
    return false; // TODO
}
