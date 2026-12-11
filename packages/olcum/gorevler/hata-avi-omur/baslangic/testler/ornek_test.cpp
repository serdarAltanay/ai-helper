#include <array>
#include <cstring>
#include <string>

#include "test.h"
#include "yonlendirici.hpp"

namespace {

void temel()
{
    Yonlendirici y;
    y.kaydet("ping", [](std::string_view arg) { return "pong " + std::string(arg); });
    const auto c = y.calistir("ping 1");
    TEST_KONTROL(c.has_value() && *c == "pong 1");
    TEST_KONTROL(!y.calistir("yok").has_value());
    std::array<char, 16> b{};
    TEST_ESIT(4, cikti_yaz(b, "test"));
    TEST_KONTROL(std::strcmp(b.data(), "test") == 0);
}

} // namespace

int main()
{
    TEST_CALISTIR(temel);
    return TEST_SONUC();
}
