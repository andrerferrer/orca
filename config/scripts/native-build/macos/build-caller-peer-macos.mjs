#!/usr/bin/env node
import { pathToFileURL } from 'node:url'
import { buildClangCliHelper } from './clang-cli-helper-macos.mjs'

export function buildCallerPeerMacos(options = {}) {
  return buildClangCliHelper({
    ...options,
    nativeDir: 'orca-caller-peer-macos',
    executable: 'orca-caller-peer',
    sources: ['main.c', 'peer_observation.c'],
    headers: ['peer_observation.h'],
    linkerFlags: ['-lbsm'],
    script: 'config/scripts/native-build/macos/build-caller-peer-macos.mjs'
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildCallerPeerMacos()
}
