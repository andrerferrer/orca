#!/usr/bin/env node
// Builds native/process-query-macos for one darwin target into
// native/process-query-macos/.build/<target>/orca-process-query.
import { pathToFileURL } from 'node:url'
import { buildClangCliHelper } from './clang-cli-helper-macos.mjs'

export function buildProcessQueryMacos(options = {}) {
  return buildClangCliHelper({
    ...options,
    nativeDir: 'process-query-macos',
    executable: 'orca-process-query',
    sources: ['main.c'],
    script: 'config/scripts/native-build/macos/build-process-query-macos.mjs'
  })
}

export function buildHostProcessQueryMacos(root) {
  if (process.platform !== 'darwin') {
    return null
  }
  return buildProcessQueryMacos({ target: `darwin-${process.arch}`, ...(root ? { root } : {}) })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2)
  const targetIndex = argv.indexOf('--target')
  const targets = targetIndex === -1 ? [`darwin-${process.arch}`] : argv[targetIndex + 1].split(',')
  for (const target of targets) {
    buildProcessQueryMacos({ target })
  }
}
