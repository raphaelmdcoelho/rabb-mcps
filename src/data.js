import { DatabaseSync } from 'node:sqlite'
import { pageText } from './content.js'

const parse = (json, fallback) => {
  try {
    return JSON.parse(json) ?? fallback
  } catch {
    return fallback
  }
}

// A Subject's Contents: named items, each with its pages.
const contents = (note) => (parse(note.content, {}).items ?? []).map((it) => ({ title: it.title, pages: (it.pages ?? []).map(pageText) }))

/**
 * Read-only view of one person's EShelf data. Every query is filtered by their id, so other accounts in the
 * same database are unreachable.
 */
export function openShelf(file, email) {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 })

  // Looked up on each call: an account created after the server started is still found.
  const owner = () => {
    const rows = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').all(email)
    if (!rows.length) throw new Error('No EShelf account has the configured email. Sign in to EShelf once, then retry.')
    if (rows.length > 1) throw new Error('More than one EShelf account has the configured email.')
    return rows[0].id
  }
  const all = (sql, ...args) => db.prepare(sql).all(owner(), ...args)

  const notes = () => all(`SELECT n.id, n.title, n.tags, n.body, n.content, n.created_at, b.title AS binder FROM notes n
    LEFT JOIN binders b ON b.id = n.binder_id AND b.owner_id = n.owner_id WHERE n.owner_id = ? ORDER BY n.id DESC`)
  const pages = () => all('SELECT id, title, content, created_at FROM pages WHERE owner_id = ? ORDER BY id DESC')

  return {
    binders() {
      const subjects = all('SELECT id, title, tags, binder_id FROM notes WHERE owner_id = ? ORDER BY id DESC')
      return all('SELECT id, title, color FROM binders WHERE owner_id = ? ORDER BY id DESC').map((b) => ({
        ...b,
        subjects: subjects.filter((n) => n.binder_id === b.id).map((n) => ({ id: n.id, title: n.title, tags: parse(n.tags, []) })),
      }))
    },
    subject(id) {
      const n = notes().find((n) => n.id === id)
      if (!n) return null
      return { id: n.id, title: n.title, binder: n.binder, tags: parse(n.tags, []), createdAt: n.created_at, ...(n.body && { body: n.body }), contents: contents(n) }
    },
    pages: () => pages().map((p) => ({ id: p.id, title: p.title, createdAt: p.created_at })),
    page(id) {
      const p = pages().find((p) => p.id === id)
      return p ? { id: p.id, title: p.title, createdAt: p.created_at, text: pageText(parse(p.content, {})) } : null
    },
    /** Case-insensitive match on titles, tags and the text written on pages. */
    search(query) {
      // shortcut: reads every row on each search; fine for one person's notebook, add an FTS index if it gets slow.
      const q = query.toLocaleLowerCase()
      const has = (s) => s?.toLocaleLowerCase().includes(q)
      const hits = []
      const hit = (where, text) => {
        const at = text.toLocaleLowerCase().indexOf(q)
        hits.push({ ...where, snippet: text.slice(Math.max(0, at - 80), at + q.length + 80) })
      }
      for (const n of notes()) {
        const where = { type: 'subject', id: n.id, title: n.title, binder: n.binder }
        for (const text of [n.title, parse(n.tags, []).join(', '), n.body]) if (has(text)) hit(where, text)
        for (const item of contents(n)) {
          if (has(item.title)) hit({ ...where, item: item.title }, item.title)
          item.pages.forEach((text, i) => has(text) && hit({ ...where, item: item.title, page: i + 1 }, text))
        }
      }
      for (const p of pages()) {
        const where = { type: 'unbound_page', id: p.id, title: p.title }
        for (const text of [p.title, pageText(parse(p.content, {}))]) if (has(text)) hit(where, text)
      }
      return hits
    },
    /** Scheduled reviews, oldest first; reviews of deleted items are left out. */
    reviews: (includeDone) =>
      all(`SELECT r.date, r.done, r.target, r.target_id AS targetId, COALESCE(n.title, p.title) AS title FROM reviews r
        LEFT JOIN notes n ON r.target = 'note' AND n.id = r.target_id AND n.owner_id = r.owner_id
        LEFT JOIN pages p ON r.target = 'page' AND p.id = r.target_id AND p.owner_id = r.owner_id
        WHERE r.owner_id = ? AND COALESCE(n.id, p.id) IS NOT NULL ORDER BY r.date, r.id`)
        .filter((r) => includeDone || !r.done)
        .map((r) => ({ date: r.date, done: !!r.done, type: r.target === 'note' ? 'subject' : 'unbound_page', id: r.targetId, title: r.title })),
    close: () => db.close(),
  }
}
