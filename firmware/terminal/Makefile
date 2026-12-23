# PC side of the terminal: tests of the queue rules and the simulator's core. Needs g++ (or CXX=clang++).
CXX ?= g++
CXXFLAGS ?= -std=c++17 -O1 -g -Wall -Wextra -Wpedantic -Werror -fsanitize=address,undefined
CORE = components/wl_terminal/punch_core.cpp
HEADER = components/wl_terminal/punch_core.h

.PHONY: test clean
test: build/test_punch_core build/core_host
	./build/test_punch_core

build/test_punch_core: tests/test_punch_core.cpp $(CORE) $(HEADER)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ tests/test_punch_core.cpp $(CORE)

build/core_host: simulator/core_host.cpp $(CORE) $(HEADER)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ simulator/core_host.cpp $(CORE)

clean:
	rm -rf build
