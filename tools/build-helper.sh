#!/bin/bash
# Builds bin/drawalong-mic, the native microphone capture (macOS, needs the Xcode command line tools: xcode-select --install).
# Without it drawalong falls back to ffmpeg, which loses about 11% of the audio of the built-in MacBook microphone.
cd "$(dirname "$0")/.."
[ -x bin/drawalong-mic ] && [ ! app/native/mic.swift -nt bin/drawalong-mic ] && exit 0
command -v swiftc >/dev/null || { echo "note: swiftc not found, microphone capture falls back to ffmpeg (xcode-select --install fixes it)"; exit 1; }
mkdir -p bin && swiftc -O app/native/mic.swift -o bin/drawalong-mic 2>/tmp/drawalong-swiftc.log && echo "built bin/drawalong-mic (native microphone capture)" || { echo "note: could not build bin/drawalong-mic (see /tmp/drawalong-swiftc.log); falling back to ffmpeg"; exit 1; }
