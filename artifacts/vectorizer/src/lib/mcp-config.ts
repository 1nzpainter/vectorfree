/**
 * MCP config snippet helpers.
 *
 * Isolated from DOM/React so they can be unit-tested in Node and reused
 * anywhere the snippet needs to be generated.
 */

/** Returns the SSE endpoint URL for a given origin. */
export function buildSseUrl(origin: string): string {
  return `${origin}/api/mcp/sse`;
}

/**
 * Returns the JSON string for the Claude Desktop claude_desktop_config.json
 * mcpServers block.
 *
 * @param origin  - The base origin to use (e.g. window.location.origin).
 * @param apiKey  - The API key to embed; defaults to '<your-api-key>' placeholder.
 */
export function buildClaudeSnippet(origin: string, apiKey = '<your-api-key>'): string {
  return JSON.stringify(
    {
      mcpServers: {
        'svg-vectorizer': {
          url: buildSseUrl(origin),
          headers: { Authorization: `Bearer ${apiKey}` },
        },
      },
    },
    null,
    2,
  );
}

/**
 * Returns the JSON string for Cursor's Settings → MCP block.
 *
 * @param origin  - The base origin to use (e.g. window.location.origin).
 * @param apiKey  - The API key to embed; defaults to '<your-api-key>' placeholder.
 */
export function buildCursorSnippet(origin: string, apiKey = '<your-api-key>'): string {
  return JSON.stringify(
    {
      'svg-vectorizer': {
        url: buildSseUrl(origin),
        headers: { Authorization: `Bearer ${apiKey}` },
      },
    },
    null,
    2,
  );
}
