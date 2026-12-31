# eshelf-mcp

A read-only [MCP](https://modelcontextprotocol.io) server that lets Claude, Codex and other agents read your EShelf notebook.

It opens EShelf's SQLite database directly and returns only the rows of the account in `ESHELF_EMAIL`. It cannot write, and it opens no network port: the agent starts it as a process and talks to it over stdin/stdout.

## Tools

| Tool | Returns |
| --- | --- |
| `list_binders` | Binders and their subjects, with tags |
| `get_subject` | One subject's contents and the text on its pages |
| `list_unbound_pages` | Pages in no binder |
| `get_unbound_page` | The text of one unbound page |
| `search` | Matches in titles, tags and page text |
| `list_reviews` | The review schedule |

Hand-drawn strokes and images are reported as present, but their content is not readable.

## Setup

Needs Node.js 24 or newer, on the machine that holds the database.

```sh
npm install
cp .env.example .env   # set ESHELF_DB and ESHELF_EMAIL
npm test
```

On the production VPS the database is in the `eshelf_data` Docker volume; this prints its folder (reading it needs root):

```sh
docker volume inspect eshelf_data -f '{{.Mountpoint}}'
```

## Add it to an agent

### On the same machine as the database

Claude Code:

```sh
claude mcp add --scope user eshelf -- node --env-file=/root/repos/eshelf-mcp/.env /root/repos/eshelf-mcp/src/index.js
```

Codex:

```sh
codex mcp add eshelf -- node --env-file=/root/repos/eshelf-mcp/.env /root/repos/eshelf-mcp/src/index.js
```

### From another computer

Run the server on the VPS through SSH (key login, so there is no password prompt):

```sh
claude mcp add --scope user eshelf -- ssh root@your-vps node --env-file=/root/repos/eshelf-mcp/.env /root/repos/eshelf-mcp/src/index.js
codex mcp add eshelf -- ssh root@your-vps node --env-file=/root/repos/eshelf-mcp/.env /root/repos/eshelf-mcp/src/index.js
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "eshelf": {
      "command": "ssh",
      "args": ["root@your-vps", "node", "--env-file=/root/repos/eshelf-mcp/.env", "/root/repos/eshelf-mcp/src/index.js"]
    }
  }
}
```

claude.ai and other web or phone clients only accept remote HTTP servers, so this server does not work there.

## Maintenance

The queries depend on EShelf's table layout and page JSON (`server/index.js`, `server/auth.js` and `src/NoteEditor.jsx` in the EShelf repository). Update this server when those change.
