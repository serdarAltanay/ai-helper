#include <future>

#include "is_havuzu.hpp"
#include "test.h"

namespace {

void basit()
{
    IsHavuzu h(2, 4);
    auto f = h.gonder([] { return 21 * 2; });
    TEST_ESIT(42, f.get());
    h.kapat();
}

} // namespace

int main()
{
    TEST_CALISTIR(basit);
    return TEST_SONUC();
}
