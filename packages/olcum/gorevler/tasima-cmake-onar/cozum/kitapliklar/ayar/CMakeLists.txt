add_library(ayar STATIC src/ayar.cpp)
target_include_directories(ayar PUBLIC include)
# ayar.hpp hem protokol hem ortak başlıklarını içerir: kullanıcılar da onlara erişmeli.
target_link_libraries(ayar PUBLIC protokol ortak)
