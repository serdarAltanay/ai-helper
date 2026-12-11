#include "bicim.h"

int vbicimle(char *hedef, size_t boyut, const char *bicim, va_list ap)
{
    (void)bicim;
    (void)ap;
    if (boyut > 0u) {
        hedef[0] = '\0';
    }
    return 0; /* TODO */
}

int bicimle(char *hedef, size_t boyut, const char *bicim, ...)
{
    va_list ap;
    va_start(ap, bicim);
    const int n = vbicimle(hedef, boyut, bicim, ap);
    va_end(ap);
    return n;
}
