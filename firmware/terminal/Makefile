# PC side of the terminal: tests of the queue rules and the texts, and the simulator's core.
# Needs g++ (or CXX=clang++).
CXX ?= g++
CXXFLAGS ?= -std=c++17 -O1 -g -Wall -Wextra -Wpedantic -Werror -fsanitize=address,undefined
SRC = components/wl_terminal
CORE = $(SRC)/punch_core.cpp

.PHONY: test clean
test: build/test_punch_core build/test_punch_text build/core_host
	./build/test_punch_core
	./build/test_punch_text

build/test_punch_core: tests/test_punch_core.cpp $(CORE) $(SRC)/punch_core.h
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ tests/test_punch_core.cpp $(CORE)

build/test_punch_text: tests/test_punch_text.cpp $(SRC)/punch_text.cpp $(CORE) $(SRC)/punch_text.h $(SRC)/punch_core.h
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ tests/test_punch_text.cpp $(SRC)/punch_text.cpp $(CORE)

build/core_host: simulator/core_host.cpp $(CORE) $(SRC)/punch_core.h
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ simulator/core_host.cpp $(CORE)

clean:
	rm -rf build
