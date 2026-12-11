cmake_minimum_required(VERSION 3.20)
project(gecit LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR})

option(GECIT_TESTLER "Birim testlerini derle" ON)

add_compile_options(-Wall -Wextra)

add_subdirectory(kitapliklar/ortak)
add_subdirectory(kitapliklar/protokol)
add_subdirectory(kitapliklar/ayarlar)
add_subdirectory(uygulama)

if(GECIT_TESTLER)
  add_subdirectory(testler)
endif()
