#include <cstdint>
#include <cstdlib>
#include <new>
#include <string>
#include <utility>

#include "sabit_vektor.hpp"
#include "test.h"

// ---- yığın kullanımını say
static int yigin_ayirma = 0;
void* operator new(std::size_t n)
{
    yigin_ayirma++;
    void* p = std::malloc(n ? n : 1);
    if (!p) {
        throw std::bad_alloc();
    }
    return p;
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

// ---- yaşam döngüsünü izleyen tür (varsayılan kurucusu yok)
struct Iz {
    static int canli;
    static int kopya;
    static int tasima;
    int deger;
    bool tasindi = false;
    explicit Iz(int d) : deger(d) { canli++; }
    Iz(const Iz& o) : deger(o.deger) { canli++; kopya++; }
    Iz(Iz&& o) noexcept : deger(o.deger) { canli++; tasima++; o.tasindi = true; }
    Iz& operator=(const Iz& o) { deger = o.deger; kopya++; tasindi = false; return *this; }
    Iz& operator=(Iz&& o) noexcept { deger = o.deger; tasima++; tasindi = false; o.tasindi = true; return *this; }
    ~Iz() { canli--; }
};
int Iz::canli = 0;
int Iz::kopya = 0;
int Iz::tasima = 0;

static void sifirla() { Iz::canli = Iz::kopya = Iz::tasima = 0; }

struct alignas(32) Hizali {
    std::uint8_t b[3];
};

static void kapasite_ve_dolu(void)
{
    SabitVektor<int, 3> v;
    TEST_KONTROL(v.empty());
    TEST_KONTROL(v.push_back(1));
    TEST_KONTROL(v.push_back(2));
    TEST_KONTROL(v.push_back(3));
    TEST_KONTROL(v.full());
    TEST_KONTROL(!v.push_back(4));
    TEST_KONTROL(v.emplace_back(5) == nullptr);
    TEST_ESIT(3, v.size());
    static_assert(SabitVektor<int, 3>::capacity() == 3);
    int t = 0;
    for (int x : v) {
        t += x;
    }
    TEST_ESIT(6, t);
}

static void varsayilan_kurucu_gerekmez(void)
{
    sifirla();
    {
        SabitVektor<Iz, 100> v;
        TEST_ESIT(0, Iz::canli); // boş kap hiç eleman kurmaz
        Iz* p = v.emplace_back(7);
        TEST_KONTROL(p != nullptr && p->deger == 7);
        TEST_ESIT(1, Iz::canli);
    }
    TEST_ESIT(0, Iz::canli);
}

static void yasam_dongusu(void)
{
    sifirla();
    {
        SabitVektor<Iz, 8> v;
        for (int i = 0; i < 5; i++) {
            v.emplace_back(i);
        }
        TEST_ESIT(5, Iz::canli);
        v.pop_back();
        TEST_ESIT(4, Iz::canli);
        TEST_ESIT(4, v.size());
        v.clear();
        TEST_ESIT(0, Iz::canli);
        TEST_KONTROL(v.empty());
        v.pop_back(); // boşken etkisiz
        TEST_ESIT(0, v.size());
        Iz a(9);
        v.push_back(a);
        v.push_back(Iz(10));
        TEST_ESIT(1, Iz::kopya);
        TEST_KONTROL(Iz::tasima >= 1);
        TEST_ESIT(3, Iz::canli);
    }
    TEST_ESIT(0, Iz::canli);
}

static void kopyalama(void)
{
    sifirla();
    {
        SabitVektor<Iz, 6> a;
        a.emplace_back(1);
        a.emplace_back(2);
        SabitVektor<Iz, 6> b(a);
        TEST_ESIT(2, b.size());
        TEST_ESIT(2, b[1].deger);
        TEST_ESIT(4, Iz::canli);
        b[0].deger = 100;
        TEST_ESIT(1, a[0].deger);
        SabitVektor<Iz, 6> c;
        c.emplace_back(50);
        c.emplace_back(51);
        c.emplace_back(52);
        c = a;
        TEST_ESIT(2, c.size());
        TEST_ESIT(1, c[0].deger);
        TEST_ESIT(6, Iz::canli);
        const SabitVektor<Iz, 6>& kendisi = c;
        c = kendisi; // kendine atama
        TEST_ESIT(2, c.size());
        TEST_ESIT(2, c[1].deger);
    }
    TEST_ESIT(0, Iz::canli);
}

static void tasima(void)
{
    sifirla();
    {
        SabitVektor<Iz, 6> a;
        a.emplace_back(1);
        a.emplace_back(2);
        a.emplace_back(3);
        SabitVektor<Iz, 6> b(std::move(a));
        TEST_ESIT(3, b.size());
        TEST_ESIT(0, a.size()); // taşınan kaynak boşalır
        TEST_ESIT(3, Iz::canli);
        TEST_ESIT(0, Iz::kopya);
        SabitVektor<Iz, 6> c;
        c.emplace_back(7);
        c = std::move(b);
        TEST_ESIT(3, c.size());
        TEST_ESIT(0, b.size());
        TEST_ESIT(3, c[2].deger);
        TEST_ESIT(3, Iz::canli);
        TEST_ESIT(0, Iz::kopya);
    }
    TEST_ESIT(0, Iz::canli);
}

static void insert_erase(void)
{
    sifirla();
    {
        SabitVektor<Iz, 5> v;
        v.emplace_back(1);
        v.emplace_back(3);
        TEST_KONTROL(v.insert(1, Iz(2)));
        TEST_KONTROL(v.insert(0, Iz(0)));
        TEST_KONTROL(v.insert(4, Iz(4)));
        TEST_ESIT(5, v.size());
        for (int i = 0; i < 5; i++) {
            TEST_ESIT(i, v[static_cast<std::size_t>(i)].deger);
        }
        TEST_KONTROL(!v.insert(0, Iz(9)));
        TEST_ESIT(5, Iz::canli);
        TEST_KONTROL(v.erase(0));
        TEST_KONTROL(v.erase(2));
        TEST_ESIT(3, v.size());
        TEST_ESIT(1, v[0].deger);
        TEST_ESIT(2, v[1].deger);
        TEST_ESIT(4, v[2].deger);
        TEST_KONTROL(!v.erase(3));
        TEST_ESIT(3, Iz::canli);
        TEST_KONTROL(!v.insert(5, Iz(1)));
        TEST_ESIT(3, Iz::canli);
    }
    TEST_ESIT(0, Iz::canli);
}

static void kendi_elemanini_ekle(void)
{
    SabitVektor<std::string, 4> v;
    v.push_back("bir-uzun-dizgi-kucuk-dizgi-eniyilestirmesini-asar");
    v.push_back("iki");
    TEST_KONTROL(v.insert(0, v[1]));
    TEST_KONTROL(v[0] == "iki");
    TEST_KONTROL(v[2] == "iki");
    TEST_KONTROL(v.insert(1, v[1]));
    TEST_KONTROL(v[1] == "bir-uzun-dizgi-kucuk-dizgi-eniyilestirmesini-asar");
}

static void hizalama(void)
{
    SabitVektor<Hizali, 5> v;
    for (int i = 0; i < 5; i++) {
        Hizali h{};
        TEST_KONTROL(v.push_back(h));
    }
    for (auto& h : v) {
        TEST_ESIT(0, reinterpret_cast<std::uintptr_t>(&h) % 32u);
    }
}

static void yigin_kullanilmaz(void)
{
    int once = yigin_ayirma;
    {
        SabitVektor<Iz, 16> v;
        for (int i = 0; i < 16; i++) {
            v.emplace_back(i);
        }
        SabitVektor<Iz, 16> k(v);
        SabitVektor<Iz, 16> t(std::move(k));
        v.erase(3);
        v.insert(3, Iz(3));
        t = v;
    }
    TEST_ESIT(once, yigin_ayirma);
}

static void tasima_sonrasi_kullanim(void)
{
    SabitVektor<int, 4> a;
    a.push_back(1);
    SabitVektor<int, 4> b(std::move(a));
    TEST_KONTROL(a.push_back(5));
    TEST_ESIT(1, a.size());
    TEST_ESIT(5, a[0]);
    TEST_ESIT(1, b[0]);
}

int main()
{
    TEST_CALISTIR(kapasite_ve_dolu);
    TEST_CALISTIR(varsayilan_kurucu_gerekmez);
    TEST_CALISTIR(yasam_dongusu);
    TEST_CALISTIR(kopyalama);
    TEST_CALISTIR(tasima);
    TEST_CALISTIR(insert_erase);
    TEST_CALISTIR(kendi_elemanini_ekle);
    TEST_CALISTIR(hizalama);
    TEST_CALISTIR(yigin_kullanilmaz);
    TEST_CALISTIR(tasima_sonrasi_kullanim);
    return TEST_SONUC();
}
