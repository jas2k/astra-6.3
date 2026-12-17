#!/bin/sh
set -e
clang++ -O3 -std=c++17 -Wall -Wextra tests/pinetest.cpp -o tests/pinetest
ffmpeg -v error -i assets/pine.png -f rawvideo -pix_fmt rgba - | tests/pinetest 660 "$@" | ffmpeg -y -v error -i - -vf scale=1600:-1:flags=area tests/pinetest.png
