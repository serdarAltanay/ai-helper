#pragma once

// Test için global ayırıcı: bırakılan bellek 0xDD ile doldurulur ve hiç geri verilmez (karantina).
// Böylece serbest bırakılmış belleğe erişen kod rastgele değil, her seferinde aynı biçimde bozulur.

#include <cstddef>
#include <cstdlib>
#include <cstring>
#include <new>

#if defined(_WIN32)
#include <malloc.h>
#define ZEHIR_BOYUT(p) _msize(p)
#else
#include <malloc.h>
#define ZEHIR_BOYUT(p) malloc_usable_size(p)
#endif

void* operator new(std::size_t n)
{
    void* p = std::malloc(n == 0u ? 1u : n);
    if (p == nullptr) {
        throw std::bad_alloc();
    }
    std::memset(p, 0xCD, n == 0u ? 1u : n);
    return p;
}

void operator delete(void* p) noexcept
{
    if (p != nullptr) {
        std::memset(p, 0xDD, ZEHIR_BOYUT(p));
    }
}

void operator delete(void* p, std::size_t) noexcept
{
    operator delete(p);
}

void* operator new[](std::size_t n)
{
    return operator new(n);
}

void operator delete[](void* p) noexcept
{
    operator delete(p);
}

void operator delete[](void* p, std::size_t) noexcept
{
    operator delete(p);
}
