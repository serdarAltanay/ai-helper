// sabit_vektor.hpp - heap kullanmayan, kapasitesi derleme zamanında sabit vektör.
#pragma once

#include <cstddef>
#include <utility>

template <typename T, std::size_t N>
class SabitVektor {
public:
    SabitVektor() = default;
    ~SabitVektor() = default;

    // TODO: kopyalama ve taşıma

    bool push_back(const T& v)
    {
        (void)v;
        return false; // TODO
    }
    bool push_back(T&& v)
    {
        (void)v;
        return false; // TODO
    }
    template <typename... A>
    T* emplace_back(A&&... a)
    {
        ((void)a, ...);
        return nullptr; // TODO
    }
    void pop_back() {}                 // TODO
    void clear() {}                    // TODO
    bool insert(std::size_t konum, const T& v)
    {
        (void)konum;
        (void)v;
        return false; // TODO
    }
    bool erase(std::size_t konum)
    {
        (void)konum;
        return false; // TODO
    }

    std::size_t size() const { return 0; } // TODO
    static constexpr std::size_t capacity() { return N; }
    bool empty() const { return size() == 0; }
    bool full() const { return size() == N; }

    T* data() { return nullptr; }             // TODO
    const T* data() const { return nullptr; } // TODO
    T& operator[](std::size_t i) { return data()[i]; }
    const T& operator[](std::size_t i) const { return data()[i]; }
    T* begin() { return data(); }
    T* end() { return data() + size(); }
    const T* begin() const { return data(); }
    const T* end() const { return data() + size(); }
};
