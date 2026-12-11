#include "olaycu.h"

#include <stddef.h>

/* ---------------------------------------------------------------------------------- iç veri yapıları */

typedef struct {
    olay_t *depo;
    uint8_t boyu;
    uint8_t bas;
    uint8_t adet;
} kuyruk_t;

typedef struct {
    isleyici_t isleyici;
    void *baglam;
    uint8_t oncelik;
    kuyruk_t kuyruk;
    kuyruk_t erteleme;
    uint32_t kayip;
} gorev_t;

typedef enum { Z_BOS = 0, Z_CALISIYOR, Z_TESLIM_BEKLIYOR } zaman_durum_t;

typedef struct {
    zaman_durum_t durum;
    gorev_no_t hedef;
    uint16_t sinyal;
    uint32_t sonraki;
    uint32_t periyot;
    uint32_t sayac;
} zamanlayici_t;

static gorev_t gorevler_[OLAYCU_AZAMI_GOREV];
static int8_t gorev_sayisi_;
static int8_t son_calisan_[OLAYCU_ONCELIK_SAYISI];
static uint16_t aboneler_[OLAYCU_SINYAL_SAYISI]; /* bit g: görev g abone */
static zamanlayici_t zamanlayicilar_[OLAYCU_AZAMI_ZAMANLAYICI];
static uint32_t zaman_;

/* ------------------------------------------------------------------------- kuyruk (kritik bölgede) */

static bool kuyruk_sona(kuyruk_t *k, const olay_t *o)
{
    if (k->adet == k->boyu) {
        return false;
    }
    k->depo[(uint8_t)((k->bas + k->adet) % k->boyu)] = *o;
    k->adet++;
    return true;
}

static bool kuyruk_one(kuyruk_t *k, const olay_t *o)
{
    if (k->adet == k->boyu) {
        return false;
    }
    k->bas = (uint8_t)((k->bas + k->boyu - 1u) % k->boyu);
    k->depo[k->bas] = *o;
    k->adet++;
    return true;
}

static void kuyruk_al(kuyruk_t *k, olay_t *o)
{
    *o = k->depo[k->bas];
    k->bas = (uint8_t)((k->bas + 1u) % k->boyu);
    k->adet--;
}

/* kaynak'ı eşleşen olayları siler, kalanların sırasını korur. */
static void kuyruk_ayikla(kuyruk_t *k, uint8_t kaynak)
{
    uint8_t yaz = 0;
    for (uint8_t i = 0; i < k->adet; ++i) {
        const olay_t o = k->depo[(uint8_t)((k->bas + i) % k->boyu)];
        if (o.kaynak != kaynak) {
            k->depo[(uint8_t)((k->bas + yaz) % k->boyu)] = o;
            yaz++;
        }
    }
    k->adet = yaz;
}

static bool gecerli(gorev_no_t g) { return g >= 0 && g < gorev_sayisi_; }

/* Kritik bölge içinde: olayı gönderir, doluysa kaybı sayar. */
static bool ekle(gorev_no_t g, const olay_t *o, bool one)
{
    kuyruk_t *k = &gorevler_[g].kuyruk;
    const bool tamam = one ? kuyruk_one(k, o) : kuyruk_sona(k, o);
    if (!tamam) {
        gorevler_[g].kayip++;
    }
    return tamam;
}

/* ---------------------------------------------------------------------------------------- başlatma */

void olaycu_baslat(void)
{
    olaycu_port_kritik_gir();
    gorev_sayisi_ = 0;
    for (int i = 0; i < OLAYCU_ONCELIK_SAYISI; ++i) {
        son_calisan_[i] = -1;
    }
    for (int i = 0; i < OLAYCU_SINYAL_SAYISI; ++i) {
        aboneler_[i] = 0;
    }
    for (int i = 0; i < OLAYCU_AZAMI_ZAMANLAYICI; ++i) {
        zamanlayicilar_[i].durum = Z_BOS;
    }
    zaman_ = 0;
    olaycu_port_kritik_cik();
}

/* ------------------------------------------------------------------------------------------ görevler */

gorev_no_t gorev_olustur(uint8_t oncelik, isleyici_t isleyici, void *baglam, olay_t *kuyruk, uint8_t kuyruk_boyu)
{
    if (oncelik >= OLAYCU_ONCELIK_SAYISI || isleyici == NULL || kuyruk == NULL || kuyruk_boyu == 0u) {
        return -1;
    }
    olaycu_port_kritik_gir();
    if (gorev_sayisi_ >= OLAYCU_AZAMI_GOREV) {
        olaycu_port_kritik_cik();
        return -1;
    }
    const gorev_no_t g = gorev_sayisi_++;
    gorev_t *t = &gorevler_[g];
    t->isleyici = isleyici;
    t->baglam = baglam;
    t->oncelik = oncelik;
    t->kuyruk.depo = kuyruk;
    t->kuyruk.boyu = kuyruk_boyu;
    t->kuyruk.bas = 0;
    t->kuyruk.adet = 0;
    t->erteleme.depo = NULL;
    t->erteleme.boyu = 0;
    t->erteleme.bas = 0;
    t->erteleme.adet = 0;
    t->kayip = 0;
    const olay_t basla = {SINYAL_BASLA, 0u, 0u};
    (void)kuyruk_sona(&t->kuyruk, &basla);
    olaycu_port_kritik_cik();
    return g;
}

uint8_t gorev_bekleyen(gorev_no_t g)
{
    olaycu_port_kritik_gir();
    const uint8_t n = gecerli(g) ? gorevler_[g].kuyruk.adet : 0u;
    olaycu_port_kritik_cik();
    return n;
}

uint32_t gorev_kayip(gorev_no_t g)
{
    olaycu_port_kritik_gir();
    const uint32_t n = gecerli(g) ? gorevler_[g].kayip : 0u;
    olaycu_port_kritik_cik();
    return n;
}

/* -------------------------------------------------------------------------------------------- olaylar */

static int gonder(gorev_no_t hedef, uint16_t sinyal, uint32_t veri, bool one)
{
    const olay_t o = {sinyal, 0u, veri};
    olaycu_port_kritik_gir();
    int r;
    if (!gecerli(hedef)) {
        r = -2;
    } else {
        r = ekle(hedef, &o, one) ? 0 : -1;
    }
    olaycu_port_kritik_cik();
    return r;
}

int olay_gonder(gorev_no_t hedef, uint16_t sinyal, uint32_t veri) { return gonder(hedef, sinyal, veri, false); }

int olay_one_gonder(gorev_no_t hedef, uint16_t sinyal, uint32_t veri) { return gonder(hedef, sinyal, veri, true); }

static int abonelik(gorev_no_t g, uint16_t sinyal, bool ol)
{
    olaycu_port_kritik_gir();
    int r = -1;
    if (gecerli(g) && sinyal < OLAYCU_SINYAL_SAYISI) {
        const uint16_t bit = (uint16_t)(1u << (unsigned)g);
        aboneler_[sinyal] = ol ? (uint16_t)(aboneler_[sinyal] | bit) : (uint16_t)(aboneler_[sinyal] & ~bit);
        r = 0;
    }
    olaycu_port_kritik_cik();
    return r;
}

int abone_ol(gorev_no_t g, uint16_t sinyal) { return abonelik(g, sinyal, true); }

int abonelik_birak(gorev_no_t g, uint16_t sinyal) { return abonelik(g, sinyal, false); }

int olay_yayinla(uint16_t sinyal, uint32_t veri)
{
    if (sinyal >= OLAYCU_SINYAL_SAYISI) {
        return -1;
    }
    const olay_t o = {sinyal, 0u, veri};
    int adet = 0;
    olaycu_port_kritik_gir();
    for (gorev_no_t g = 0; g < gorev_sayisi_; ++g) {
        if ((aboneler_[sinyal] & (1u << (unsigned)g)) != 0u && ekle(g, &o, false)) {
            adet++;
        }
    }
    olaycu_port_kritik_cik();
    return adet;
}

/* ------------------------------------------------------------------------------------- zamanlayıcılar */

zaman_no_t zaman_olayi_kur(gorev_no_t hedef, uint16_t sinyal, uint32_t ilk_tik, uint32_t periyot_tik)
{
    if (ilk_tik == 0u) {
        return -1;
    }
    olaycu_port_kritik_gir();
    zaman_no_t sonuc = -1;
    if (gecerli(hedef)) {
        for (zaman_no_t z = 0; z < OLAYCU_AZAMI_ZAMANLAYICI; ++z) {
            zamanlayici_t *t = &zamanlayicilar_[z];
            if (t->durum == Z_BOS) {
                t->durum = Z_CALISIYOR;
                t->hedef = hedef;
                t->sinyal = sinyal;
                t->sonraki = zaman_ + ilk_tik;
                t->periyot = periyot_tik;
                t->sayac = 0;
                sonuc = z;
                break;
            }
        }
    }
    olaycu_port_kritik_cik();
    return sonuc;
}

int zaman_olayi_iptal(zaman_no_t z)
{
    if (z < 0 || z >= OLAYCU_AZAMI_ZAMANLAYICI) {
        return -1;
    }
    olaycu_port_kritik_gir();
    zamanlayici_t *t = &zamanlayicilar_[z];
    int r = -1;
    if (t->durum != Z_BOS) {
        kuyruk_ayikla(&gorevler_[t->hedef].kuyruk, (uint8_t)(z + 1));
        t->durum = Z_BOS;
        r = 0;
    }
    olaycu_port_kritik_cik();
    return r;
}

void olaycu_tik(void)
{
    olaycu_port_kritik_gir();
    zaman_++;
    for (zaman_no_t z = 0; z < OLAYCU_AZAMI_ZAMANLAYICI; ++z) {
        zamanlayici_t *t = &zamanlayicilar_[z];
        if (t->durum != Z_CALISIYOR || t->sonraki != zaman_) {
            continue;
        }
        t->sayac++;
        const olay_t o = {t->sinyal, (uint8_t)(z + 1), t->sayac};
        const bool girdi = ekle(t->hedef, &o, false);
        if (t->periyot != 0u) {
            t->sonraki += t->periyot;
        } else {
            t->durum = girdi ? Z_TESLIM_BEKLIYOR : Z_BOS;
        }
    }
    olaycu_port_kritik_cik();
}

uint32_t olaycu_zaman(void)
{
    olaycu_port_kritik_gir();
    const uint32_t z = zaman_;
    olaycu_port_kritik_cik();
    return z;
}

/* ------------------------------------------------------------------------------------------ erteleme */

int gorev_erteleme_ayarla(gorev_no_t g, olay_t *depo, uint8_t boyu)
{
    if (depo == NULL || boyu == 0u) {
        return -1;
    }
    olaycu_port_kritik_gir();
    int r = -1;
    if (gecerli(g) && gorevler_[g].erteleme.depo == NULL) {
        kuyruk_t *k = &gorevler_[g].erteleme;
        k->depo = depo;
        k->boyu = boyu;
        k->bas = 0;
        k->adet = 0;
        r = 0;
    }
    olaycu_port_kritik_cik();
    return r;
}

int olay_ertele(gorev_no_t g, const olay_t *o)
{
    if (o == NULL) {
        return -1;
    }
    olay_t kopya = *o;
    kopya.kaynak = 0;
    olaycu_port_kritik_gir();
    int r = -1;
    if (gecerli(g) && gorevler_[g].erteleme.depo != NULL && kuyruk_sona(&gorevler_[g].erteleme, &kopya)) {
        r = 0;
    }
    olaycu_port_kritik_cik();
    return r;
}

bool olay_geri_cagir(gorev_no_t g)
{
    olaycu_port_kritik_gir();
    bool r = false;
    if (gecerli(g)) {
        gorev_t *t = &gorevler_[g];
        if (t->erteleme.adet > 0u && t->kuyruk.adet < t->kuyruk.boyu) {
            olay_t o;
            kuyruk_al(&t->erteleme, &o);
            (void)kuyruk_one(&t->kuyruk, &o);
            r = true;
        }
    }
    olaycu_port_kritik_cik();
    return r;
}

/* ----------------------------------------------------------------------------------------- çalıştırma */

/* Kritik bölgede: seçilecek görev ya da -1. */
static gorev_no_t gorev_sec(void)
{
    for (int p = OLAYCU_ONCELIK_SAYISI - 1; p >= 0; --p) {
        const int8_t son = son_calisan_[p];
        for (int8_t i = 0; i < gorev_sayisi_; ++i) {
            const gorev_no_t g = (gorev_no_t)((son + 1 + i) % gorev_sayisi_);
            if (gorevler_[g].oncelik == (uint8_t)p && gorevler_[g].kuyruk.adet > 0u) {
                return g;
            }
        }
    }
    return -1;
}

bool olaycu_bir_adim(void)
{
    olaycu_port_kritik_gir();
    const gorev_no_t g = gorev_sec();
    if (g < 0) {
        olaycu_port_kritik_cik();
        return false;
    }
    gorev_t *t = &gorevler_[g];
    olay_t o;
    kuyruk_al(&t->kuyruk, &o);
    son_calisan_[t->oncelik] = g;
    if (o.kaynak != 0u) {
        zamanlayici_t *z = &zamanlayicilar_[o.kaynak - 1u];
        if (z->durum == Z_TESLIM_BEKLIYOR) {
            z->durum = Z_BOS;
        }
    }
    const isleyici_t isleyici = t->isleyici;
    void *const baglam = t->baglam;
    olaycu_port_kritik_cik();
    isleyici(g, &o, baglam);
    return true;
}

uint32_t olaycu_calistir(uint32_t azami_adim, void (*bosta)(void))
{
    uint32_t n = 0;
    while (n < azami_adim) {
        if (!olaycu_bir_adim()) {
            if (bosta != NULL) {
                bosta();
            }
            return n;
        }
        n++;
    }
    return n;
}
