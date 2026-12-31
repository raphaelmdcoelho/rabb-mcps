import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const dir = mkdtempSync(join(tmpdir(), 'eshelf-mcp-'))
const file = join(dir, 'eshelf.db')
let client

const page = {
  texts: [{ id: 'a', text: 'Mitochondria' }, { id: 'b', text: 'ATP' }],
  links: [{ id: 'l', from: 'a', to: 'b', arrow: 'end' }],
  stickers: [{ id: 's', src: '/api/images/x.png' }],
  strokes: [{ id: 'k', pts: [[0, 0]] }],
}

before(async () => {
  const db = new DatabaseSync(file)
  // The columns this server reads, as EShelf's server/index.js and server/auth.js create them.
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, sub TEXT, email TEXT, name TEXT);
    CREATE TABLE binders (id INTEGER PRIMARY KEY, title TEXT, color TEXT, owner_id INTEGER);
    CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, body TEXT DEFAULT '', tags TEXT DEFAULT '[]', content TEXT DEFAULT '{}', created_at TEXT, binder_id INTEGER, owner_id INTEGER);
    CREATE TABLE pages (id INTEGER PRIMARY KEY, title TEXT, content TEXT DEFAULT '{}', created_at TEXT, owner_id INTEGER);
    CREATE TABLE reviews (id INTEGER PRIMARY KEY, target TEXT, target_id INTEGER, date TEXT, done INTEGER, owner_id INTEGER);
    INSERT INTO users (id, email) VALUES (1, 'Me@example.com'), (2, 'other@example.com');
    INSERT INTO binders VALUES (1, 'Biology', 'blue', 1), (2, 'Secret binder', 'red', 2);
    INSERT INTO pages VALUES (1, 'Loose idea', '{"texts":[{"id":"t","text":"buy chalk"}]}', '2026-01-01', 1), (2, 'Secret page', '{}', '2026-01-01', 2);
    INSERT INTO reviews VALUES (1, 'note', 1, '2026-02-01', 0, 1), (2, 'page', 1, '2026-01-01', 1, 1), (3, 'note', 2, '2026-01-01', 0, 2), (4, 'note', 2, '2026-01-01', 0, 1), (5, 'note', 99, '2026-01-01', 0, 1);
  `)
  const note = db.prepare('INSERT INTO notes (id, title, tags, content, binder_id, owner_id) VALUES (?, ?, ?, ?, ?, ?)')
  note.run(1, 'Cells', '["exam"]', JSON.stringify({ items: [{ title: 'Energy', pages: [page] }] }), 1, 1)
  note.run(2, 'Secret subject', '[]', JSON.stringify({ items: [{ title: 'Secret', pages: [page] }] }), 2, 2)
  db.close()

  client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../src/index.js', import.meta.url))],
    env: { ESHELF_DB: file, ESHELF_EMAIL: 'me@example.com' },
  }))
})
after(async () => {
  await client?.close()
  rmSync(dir, { recursive: true, force: true })
})

const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args })
  return { isError: !!res.isError, text: res.content[0].text }
}
const data = async (name, args) => JSON.parse((await call(name, args)).text)

test('every tool is declared read-only', async () => {
  const { tools } = await client.listTools()
  assert.equal(tools.length, 6)
  assert.ok(tools.every((t) => t.annotations.readOnlyHint))
})

test('lists only my binders and subjects', async () => {
  assert.deepEqual(await data('list_binders'), [{ id: 1, title: 'Biology', color: 'blue', subjects: [{ id: 1, title: 'Cells', tags: ['exam'] }] }])
  assert.deepEqual((await data('list_unbound_pages')).map((p) => p.title), ['Loose idea'])
})

test('reads page text, links, images and drawings', async () => {
  const [item] = (await data('get_subject', { id: 1 })).contents
  assert.equal(item.pages[0], 'Mitochondria\nATP\n[sticker] [image]\nLinks:\n  "Mitochondria" -> "ATP"\n(1 hand-drawn line(s), not readable as text)')
  assert.equal((await data('get_unbound_page', { id: 1 })).text, 'buy chalk')
})

test("another person's ids are not found", async () => {
  assert.deepEqual(await call('get_subject', { id: 2 }), { isError: true, text: 'Subject not found' })
  assert.deepEqual(await call('get_unbound_page', { id: 2 }), { isError: true, text: 'Page not found' })
})

test('search matches my content only', async () => {
  const hits = await data('search', { query: 'mitochondria' })
  assert.deepEqual(hits.map((h) => [h.id, h.item, h.page]), [[1, 'Energy', 1]])
  assert.equal((await data('search', { query: 'exam' }))[0].id, 1)
  assert.equal((await data('search', { query: 'chalk' }))[0].type, 'unbound_page')
  assert.deepEqual(await data('search', { query: 'secret' }), [])
  assert.equal((await call('search', { query: '   ' })).isError, true)
})

test("reviews skip done, deleted and other people's items", async () => {
  assert.deepEqual((await data('list_reviews')).map((r) => r.title), ['Cells'])
  assert.deepEqual((await data('list_reviews', { include_done: true })).map((r) => r.title), ['Loose idea', 'Cells'])
})
