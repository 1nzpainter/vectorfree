# SVG Vectorizer — MCP Server

Convert raster images to SVG vectors directly inside Claude Desktop, Cursor, Windsurf, or any other MCP-compatible AI client.

## What it does

The MCP server exposes two tools over HTTP+SSE:

| Tool | Description |
|------|-------------|
| `vectorize_image` | Convert a base64-encoded PNG/JPEG/WebP image to an SVG. Costs **1 token** per call. |
| `check_balance` | Return your remaining token count. |

## Prerequisites

1. **An account on the web app** — tokens are purchased there.
2. **An API key** — generate one under **Settings → API Keys** in the web app.

## Setup

### Claude Desktop

Open `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows) and add the `svg-vectorizer` entry:

```json
{
  "mcpServers": {
    "svg-vectorizer": {
      "url": "https://<your-domain>/api/mcp/sse",
      "headers": {
        "Authorization": "Bearer <your-api-key>"
      }
    }
  }
}
```

Replace `<your-domain>` with the app's published domain and `<your-api-key>` with the key you generated.

Restart Claude Desktop. You should see **svg-vectorizer** in the tools list.

### Cursor

Open **Settings → MCP** and add:

```json
{
  "svg-vectorizer": {
    "url": "https://<your-domain>/api/mcp/sse",
    "headers": {
      "Authorization": "Bearer <your-api-key>"
    }
  }
}
```

### Windsurf / other SSE-capable clients

Use the SSE endpoint `https://<your-domain>/api/mcp/sse` with `Authorization: Bearer <key>` as a custom header.

## Using the tools

### `vectorize_image`

Ask your AI assistant to convert an image to SVG. For example:

```
Convert this image to SVG: [paste base64 or attach file]
```

Claude will call `vectorize_image` automatically. You can also specify options:

| Option | Values | Default | Description |
|--------|--------|---------|-------------|
| `palette` | `color`, `grayscale`, `blackwhite` | `color` | Color mode |
| `detail` | `low`, `medium`, `high`, `ultra` | `high` | Tracing detail |
| `smoothingLevel` | `0`–`100` | `50` | 0 = sharp, 100 = smooth curves |
| `colorCount` | `2`–`32` | `16` | Number of colors |

### `check_balance`

```
How many vectorization tokens do I have left?
```

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/mcp/sse` | SSE stream — clients connect here |
| `POST` | `/api/mcp/messages` | Message endpoint — clients post tool calls here |

## Error messages

| Error | Meaning |
|-------|---------|
| `Unauthorized` | API key missing or invalid |
| `Insufficient tokens` | Balance is 0; purchase more on the web app |
| `Vectorization failed (HTTP 4xx/5xx)` | Server-side error — details included in message |

## Token pricing

Tokens are purchased on the web app. Each `vectorize_image` call deducts exactly **1 token** from your account balance. Use `check_balance` at any time to see your remaining count.
