#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { openShelf } from './data.js'
import { createServer } from './server.js'

const { ESHELF_DB, ESHELF_EMAIL } = process.env
if (!ESHELF_DB || !ESHELF_EMAIL) {
  console.error('Set ESHELF_DB (path to eshelf.db) and ESHELF_EMAIL (your EShelf account).')
  process.exit(1)
}
const shelf = openShelf(ESHELF_DB, ESHELF_EMAIL)
void serveStdio(() => createServer(shelf)) // stdout carries the protocol: log with console.error only
