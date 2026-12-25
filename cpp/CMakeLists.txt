cmake_minimum_required(VERSION 3.16)
project(AshveilCore CXX)

# Standalone game core: no engine dependencies, so it builds the same inside Unreal
# (see unreal/) and on its own for tests.
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# src/generated is written by tools/generate-cpp.mjs from the TypeScript battle engine
file(GLOB ASHVEIL_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/src/*.cpp ${CMAKE_CURRENT_SOURCE_DIR}/src/generated/*.cpp)
add_library(ashveil_core STATIC ${ASHVEIL_SOURCES})
target_include_directories(ashveil_core PUBLIC include third_party)
if(MSVC)
  target_compile_options(ashveil_core PRIVATE /W4)
else()
  target_compile_options(ashveil_core PRIVATE -Wall -Wextra -Wno-unused-parameter)
endif()

enable_testing()
file(GLOB ASHVEIL_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*_test.cpp)
foreach(t ${ASHVEIL_TESTS})
  get_filename_component(name ${t} NAME_WE)
  add_executable(${name} ${t})
  target_link_libraries(${name} ashveil_core)
  add_test(NAME ${name} COMMAND ${name} ${CMAKE_CURRENT_SOURCE_DIR}/.. WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/..)
endforeach()
