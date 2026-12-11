#include <stdint.h>

#include "arena.h"
#include "test.h"

static void temel_kullanim(void)
{
    static _Alignas(16) unsigned char bellek[128];
    arena_t a;
    arena_baslat(&a, bellek, sizeof bellek);
    uint32_t *d = arena_dizi_al(&a, 4, sizeof(uint32_t), _Alignof(uint32_t));
    TEST_KONTROL(d != NULL);
    TEST_ESIT(112, arena_bos(&a));
    arena_isaret_t m = arena_isaret(&a);
    TEST_KONTROL(arena_al(&a, 32, 16) != NULL);
    arena_geri_al(&a, m);
    TEST_ESIT(112, arena_bos(&a));
}

int main(void)
{
    TEST_CALISTIR(temel_kullanim);
    return TEST_SONUC();
}
