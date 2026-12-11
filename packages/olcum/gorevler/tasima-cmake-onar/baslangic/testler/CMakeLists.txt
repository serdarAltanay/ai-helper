add_executable(birim_testler birim_test.cpp)
target_link_libraries(birim_testler PRIVATE ayar)
target_include_directories(birim_testler PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
