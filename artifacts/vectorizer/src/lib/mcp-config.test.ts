/**
 * Tests for MCP config snippet helpers.
 *
 * These cover the URL-building logic that appears in the Developer page's
 * "Use with Claude Desktop / Cursor" section.  The helpers are pure functions
 * so they can be exercised in Node without a DOM.
 *
 * The key invariant: whatever origin the page is served from — the Replit dev
 * domain during development, or the production domain after deployment — the
 * generated snippet URL must use that origin verbatim.  Callers pass
 * `window.location.origin` at runtime, so the snippet always matches the host
 * a developer would actually reach.
 *
 * ## Production domains (as of the current deployment)
 *   Primary:    https://vector.free
 *   Additional: https://vectorfree.replit.app
 *
 * The tests below lock in the expected URL shape against both domains so a
 * regression (e.g. accidentally hardcoding localhost or the dev domain) is
 * caught before it ships.
 */

import { describe, it, expect } from 'vitest';
import { buildSseUrl, buildClaudeSnippet, buildCursorSnippet } from './mcp-config';

// ---------------------------------------------------------------------------
// buildSseUrl
// ---------------------------------------------------------------------------

describe('buildSseUrl', () => {
  it('appends /api/mcp/sse to the origin', () => {
    expect(buildSseUrl('https://vector.free')).toBe('https://vector.free/api/mcp/sse');
  });

  it('works with the replit.app fallback domain', () => {
    expect(buildSseUrl('https://vectorfree.replit.app')).toBe(
      'https://vectorfree.replit.app/api/mcp/sse',
    );
  });

  it('works with a dev domain (replit.dev)', () => {
    // Verifies dev-time behaviour is also consistent with the same formula.
    expect(buildSseUrl('https://abc123.replit.dev')).toBe(
      'https://abc123.replit.dev/api/mcp/sse',
    );
  });

  it('does not double-slash when origin has no trailing slash', () => {
    const url = buildSseUrl('https://vector.free');
    expect(url).not.toContain('//api');
  });
});

// ---------------------------------------------------------------------------
// buildClaudeSnippet
// ---------------------------------------------------------------------------

describe('buildClaudeSnippet', () => {
  const PROD_ORIGIN = 'https://vector.free';

  it('produces valid JSON', () => {
    expect(() => JSON.parse(buildClaudeSnippet(PROD_ORIGIN))).not.toThrow();
  });

  it('nests the server under mcpServers → svg-vectorizer', () => {
    const parsed = JSON.parse(buildClaudeSnippet(PROD_ORIGIN));
    expect(parsed).toHaveProperty('mcpServers');
    expect(parsed.mcpServers).toHaveProperty('svg-vectorizer');
  });

  it('sets the url field to the production SSE endpoint', () => {
    const parsed = JSON.parse(buildClaudeSnippet(PROD_ORIGIN));
    expect(parsed.mcpServers['svg-vectorizer'].url).toBe('https://vector.free/api/mcp/sse');
  });

  it('includes the Authorization header with the placeholder key', () => {
    const parsed = JSON.parse(buildClaudeSnippet(PROD_ORIGIN));
    expect(parsed.mcpServers['svg-vectorizer'].headers.Authorization).toBe(
      'Bearer <your-api-key>',
    );
  });

  it('embeds a real API key when one is supplied', () => {
    const parsed = JSON.parse(buildClaudeSnippet(PROD_ORIGIN, 'svk_test_abc123'));
    expect(parsed.mcpServers['svg-vectorizer'].headers.Authorization).toBe(
      'Bearer svk_test_abc123',
    );
  });

  it('uses the replit.app domain correctly', () => {
    const parsed = JSON.parse(buildClaudeSnippet('https://vectorfree.replit.app'));
    expect(parsed.mcpServers['svg-vectorizer'].url).toBe(
      'https://vectorfree.replit.app/api/mcp/sse',
    );
  });
});

// ---------------------------------------------------------------------------
// buildCursorSnippet
// ---------------------------------------------------------------------------

describe('buildCursorSnippet', () => {
  const PROD_ORIGIN = 'https://vector.free';

  it('produces valid JSON', () => {
    expect(() => JSON.parse(buildCursorSnippet(PROD_ORIGIN))).not.toThrow();
  });

  it('has the server directly under the top-level svg-vectorizer key (no mcpServers wrapper)', () => {
    const parsed = JSON.parse(buildCursorSnippet(PROD_ORIGIN));
    // Cursor format differs from Claude Desktop — no mcpServers wrapper
    expect(parsed).toHaveProperty('svg-vectorizer');
    expect(parsed).not.toHaveProperty('mcpServers');
  });

  it('sets the url field to the production SSE endpoint', () => {
    const parsed = JSON.parse(buildCursorSnippet(PROD_ORIGIN));
    expect(parsed['svg-vectorizer'].url).toBe('https://vector.free/api/mcp/sse');
  });

  it('includes the Authorization header with the placeholder key', () => {
    const parsed = JSON.parse(buildCursorSnippet(PROD_ORIGIN));
    expect(parsed['svg-vectorizer'].headers.Authorization).toBe('Bearer <your-api-key>');
  });

  it('embeds a real API key when one is supplied', () => {
    const parsed = JSON.parse(buildCursorSnippet(PROD_ORIGIN, 'svk_test_xyz789'));
    expect(parsed['svg-vectorizer'].headers.Authorization).toBe('Bearer svk_test_xyz789');
  });

  it('uses the replit.app domain correctly', () => {
    const parsed = JSON.parse(buildCursorSnippet('https://vectorfree.replit.app'));
    expect(parsed['svg-vectorizer'].url).toBe(
      'https://vectorfree.replit.app/api/mcp/sse',
    );
  });
});

// ---------------------------------------------------------------------------
// Smoke-test: snippet URLs must never contain localhost or a .replit.dev domain
// when production origins are supplied.
// ---------------------------------------------------------------------------

describe('production domain smoke-tests', () => {
  const PROD_ORIGINS = ['https://vector.free', 'https://vectorfree.replit.app'];

  for (const origin of PROD_ORIGINS) {
    it(`Claude snippet for ${origin} does not reference localhost`, () => {
      expect(buildClaudeSnippet(origin)).not.toContain('localhost');
    });

    it(`Cursor snippet for ${origin} does not reference localhost`, () => {
      expect(buildCursorSnippet(origin)).not.toContain('localhost');
    });

    it(`Claude snippet for ${origin} references the correct origin`, () => {
      expect(buildClaudeSnippet(origin)).toContain(origin);
    });

    it(`Cursor snippet for ${origin} references the correct origin`, () => {
      expect(buildCursorSnippet(origin)).toContain(origin);
    });
  }
});
