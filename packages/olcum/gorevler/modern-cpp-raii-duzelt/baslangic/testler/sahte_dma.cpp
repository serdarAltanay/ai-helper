#include <cstring>
#include <string>

#include "dma_api.h"
#include "sahte_dma.h"

namespace {

constexpr int AZAMI_KANAL = 8;
constexpr int AZAMI_JETON = 64;
constexpr int TABAN = 3; // kanal tutamakları 3'ten başlar

struct Jeton {
    bool etkin;
    void* adres;
    std::size_t boyut;
};

bool g_kanal[AZAMI_KANAL];
int g_kapasite = 4;
Jeton g_jeton[AZAMI_JETON];
int g_sonraki = 0;
int g_hata = 0;
int g_deneme = 0;
int g_hata_n = 0;
int g_baslatilan = 0;
std::string g_gunluk;

void yaz(const char* on, int n)
{
    g_gunluk += on;
    g_gunluk += std::to_string(n);
    g_gunluk += ' ';
}

bool jeton_etkin(int j)
{
    return (j >= 0) && (j < AZAMI_JETON) && g_jeton[j].etkin;
}

} // namespace

void sahte_sifirla(int kanal_kapasitesi)
{
    std::memset(g_kanal, 0, sizeof g_kanal);
    std::memset(g_jeton, 0, sizeof g_jeton);
    g_kapasite = (kanal_kapasitesi > AZAMI_KANAL) ? AZAMI_KANAL : kanal_kapasitesi;
    g_sonraki = 0;
    g_hata = 0;
    g_deneme = 0;
    g_hata_n = 0;
    g_baslatilan = 0;
    g_gunluk.clear();
}

int sahte_acik_kanal()
{
    int n = 0;
    for (bool b : g_kanal) {
        n += b ? 1 : 0;
    }
    return n;
}

int sahte_kilitli_tampon()
{
    int n = 0;
    for (const Jeton& j : g_jeton) {
        n += j.etkin ? 1 : 0;
    }
    return n;
}

int sahte_hata() { return g_hata; }
int sahte_baslatilan() { return g_baslatilan; }
int sahte_kilit_denemesi() { return g_deneme; }
void sahte_kilit_hatasi(int n) { g_hata_n = n; }
const std::string& sahte_gunluk() { return g_gunluk; }

extern "C" dma_kanal_t dma_kanal_ac(int istek)
{
    if (istek < 0) {
        return DMA_GECERSIZ;
    }
    for (int i = 0; i < g_kapasite; ++i) {
        if (!g_kanal[i]) {
            g_kanal[i] = true;
            yaz("K+", i + TABAN);
            return i + TABAN;
        }
    }
    return DMA_GECERSIZ;
}

extern "C" void dma_kanal_kapat(dma_kanal_t kanal)
{
    const int i = kanal - TABAN;
    if ((i < 0) || (i >= AZAMI_KANAL) || !g_kanal[i]) {
        ++g_hata;
        yaz("K!", kanal);
        return;
    }
    g_kanal[i] = false;
    yaz("K-", kanal);
}

extern "C" int dma_tampon_kilitle(void* adres, size_t boyut)
{
    ++g_deneme;
    if ((adres == nullptr) || (boyut == 0u) || (g_deneme == g_hata_n)) {
        return -1;
    }
    for (int k = 0; k < AZAMI_JETON; ++k) {
        const int j = (g_sonraki + k) % AZAMI_JETON;
        if (!g_jeton[j].etkin) {
            g_jeton[j] = Jeton{true, adres, boyut};
            g_sonraki = j + 1;
            yaz("T+", j);
            return j;
        }
    }
    return -1;
}

extern "C" void dma_tampon_birak(int jeton)
{
    if (!jeton_etkin(jeton)) {
        ++g_hata;
        yaz("T!", jeton);
        return;
    }
    g_jeton[jeton].etkin = false;
    yaz("T-", jeton);
}

extern "C" int dma_baslat(dma_kanal_t kanal, int kaynak_jeton, int hedef_jeton, size_t boyut)
{
    const int i = kanal - TABAN;
    if ((i < 0) || (i >= AZAMI_KANAL) || !g_kanal[i] || !jeton_etkin(kaynak_jeton) || !jeton_etkin(hedef_jeton)) {
        return -1;
    }
    if ((boyut > g_jeton[kaynak_jeton].boyut) || (boyut > g_jeton[hedef_jeton].boyut)) {
        return -1;
    }
    std::memcpy(g_jeton[hedef_jeton].adres, g_jeton[kaynak_jeton].adres, boyut);
    ++g_baslatilan;
    return 0;
}
