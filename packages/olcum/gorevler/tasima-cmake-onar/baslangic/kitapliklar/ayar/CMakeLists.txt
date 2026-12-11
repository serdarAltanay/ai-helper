add_library(ayar STATIC src/ayar.cpp)
target_include_directories(ayar PUBLIC include)
target_link_libraries(ayar PRIVATE protokol ortak)
