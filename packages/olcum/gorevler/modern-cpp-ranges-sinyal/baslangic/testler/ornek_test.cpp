#include <array>
#include <cstdint>
#include <span>
#include <vector>

#include "sinyal.hpp"
#include "test.h"

namespace {

void temel()
{
    const std::vector<int> v{1, 2, 3};
    TEST_YAKIN(2.0, sinyal::ortalama(v).value_or(0.0), 1e-12);
    const std::array<std::int16_t, 6> s{0, 1, 10, 11, 20, 21};
    const auto k = sinyal::kanal(std::span<const std::int16_t>(s), 2, 1);
    const std::vector<int> kv(k.begin(), k.end());
    TEST_KONTROL((kv == std::vector<int>{1, 11, 21}));
    TEST_KONTROL((sinyal::esik_gecisleri(std::vector<int>{0, 10, 0, 10}, 5) == std::vector<std::size_t>{1, 3}));
    TEST_KONTROL((sinyal::doyumlu_donustur<std::uint8_t>(std::vector<int>{-1, 300}) == std::vector<std::uint8_t>{0, 255}));
}

} // namespace

int main()
{
    TEST_CALISTIR(temel);
    return TEST_SONUC();
}
