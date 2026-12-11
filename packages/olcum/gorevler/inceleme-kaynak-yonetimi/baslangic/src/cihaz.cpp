#include "cihaz.hpp"

#include <algorithm>
#include <utility>

std::shared_ptr<Oturum> Cihaz::oturum_ac(std::string istemci)
{
    auto oturum = std::make_shared<Oturum>(shared_from_this(), std::move(istemci));
    oturumlar_.push_back(oturum);
    return oturum;
}

void Cihaz::oturum_kapat(const std::shared_ptr<Oturum>& oturum)
{
    std::erase(oturumlar_, oturum);
}

Kanal& Cihaz::kanal_ac(int no)
{
    Kanal& kanal = kanallar_.emplace_back(no, derinlik_);
    if (varsayilan_ == nullptr) {
        varsayilan_ = &kanal;
    }
    return kanal;
}
