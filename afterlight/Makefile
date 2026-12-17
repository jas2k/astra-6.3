CXX := clang++
CXXFLAGS := -O3 -std=c++17 -Wall -Wextra
all: build/afterlight build/audio

build/afterlight: src/afterlight.mm src/world.hpp src/pines.hpp src/aspens.hpp src/details.hpp
	mkdir -p build
	$(CXX) $(CXXFLAGS) -fobjc-arc src/afterlight.mm -framework Metal -framework Foundation -framework CoreGraphics -framework ImageIO -o $@
build/audio: src/audio.cpp
	mkdir -p build
	$(CXX) $(CXXFLAGS) src/audio.cpp -o $@
