configure_file(surum.h.in surum.h @ONLY)

add_executable(gecit main.cpp)
target_include_directories(gecit PRIVATE ${CMAKE_CURRENT_BINARY_DIR})
target_link_libraries(gecit PRIVATE ayar)
