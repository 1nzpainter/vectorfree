import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';
import { Link } from 'wouter';
import { Seo } from '@/components/seo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { Key, Copy, Trash2, Plus, ArrowLeft, Clock, AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';

interface ApiKeyRow {
  id: number;
  label: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface ListKeysResponse {
  keys: ApiKeyRow[];
}

interface CreateKeyResponse extends ApiKeyRow {
  key: string; // full plaintext — shown once
}

function useApiAuth() {
  const { getToken } = useAuth();
  return async (url: string, options: RequestInit = {}): Promise<Response> => {
    const token = await getToken();
    return fetch(url, {
      ...options,
      headers: {
        ...(options.headers as Record<string, string> | undefined ?? {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
      },
    });
  };
}

function formatDate(iso: string | null) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function DeveloperPage() {
  const { isSignedIn } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const authFetch = useApiAuth();

  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [showMcpBlock, setShowMcpBlock] = useState(false);

  const { data, isLoading } = useQuery<ListKeysResponse>({
    queryKey: ['api-keys'],
    queryFn: async () => {
      const res = await authFetch('/api/developer/keys');
      if (!res.ok) throw new Error('Failed to load API keys');
      return res.json();
    },
    enabled: !!isSignedIn,
  });

  const createMutation = useMutation({
    mutationFn: async (label: string) => {
      const res = await authFetch('/api/developer/keys', {
        method: 'POST',
        body: JSON.stringify({ label }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? 'Failed to create key');
      }
      return res.json() as Promise<CreateKeyResponse>;
    },
    onSuccess: (data) => {
      setCreatedKey(data.key);
      setNewKeyLabel('');
      setShowCreateDialog(false);
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    },
    onError: (err: Error) => {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await authFetch(`/api/developer/keys/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to revoke key');
    },
    onSuccess: () => {
      setRevokingId(null);
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      toast({ title: 'Key revoked', description: 'The API key has been permanently deleted.' });
    },
    onError: (err: Error) => {
      setRevokingId(null);
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    },
  });

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      toast({ title: 'Copied!', description: 'API key copied to clipboard.' });
    });
  };

  if (!isSignedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center text-center px-4">
        <div>
          <Key className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">Sign in required</h2>
          <p className="text-muted-foreground mb-4">Please sign in to manage your API keys.</p>
          <Link href="/sign-in">
            <Button>Sign in</Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Seo title="Developer API Keys — Image Vectorizer" description="Manage your API keys for programmatic access to the Image Vectorizer API." />

      <div className="max-w-3xl mx-auto px-4 py-10">
        {/* Header */}
        <div className="mb-8">
          <Link href="/">
            <button className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-6 transition-colors">
              <ArrowLeft className="w-4 h-4" /> Back to Vectorizer
            </button>
          </Link>
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold">API Keys</h1>
              <p className="text-muted-foreground mt-1">
                Use API keys to call the vectorization API from your own code or the MCP server.
              </p>
            </div>
            <Button onClick={() => setShowCreateDialog(true)} className="gap-2">
              <Plus className="w-4 h-4" /> New key
            </Button>
          </div>
        </div>

        {/* New key banner — shown after creation */}
        {createdKey && (
          <div className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
            <div className="flex items-start gap-3 mb-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-300">Copy your key now</p>
                <p className="text-sm text-amber-300/80">
                  This is the only time the full key will be shown. We don't store it.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded bg-black/40 px-3 py-2 text-sm font-mono text-green-400 break-all">
                {createdKey}
              </code>
              <Button size="sm" variant="outline" onClick={() => copyToClipboard(createdKey)} className="shrink-0 gap-1.5">
                <Copy className="w-3.5 h-3.5" /> Copy
              </Button>
            </div>
            {/* MCP config collapsible */}
            <div className="mt-3 border-t border-amber-500/20 pt-3">
              <button
                className="flex items-center gap-1.5 text-sm text-amber-300/80 hover:text-amber-300 transition-colors"
                onClick={() => setShowMcpBlock((v) => !v)}
              >
                {showMcpBlock ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                Use with Claude Desktop / Cursor
              </button>
              {showMcpBlock && (() => {
                const origin = window.location.origin;
                const claudeSnippet = JSON.stringify({
                  mcpServers: {
                    'svg-vectorizer': {
                      url: `${origin}/api/mcp/sse`,
                      headers: { Authorization: `Bearer ${createdKey}` },
                    },
                  },
                }, null, 2);
                const cursorSnippet = JSON.stringify({
                  'svg-vectorizer': {
                    url: `${origin}/api/mcp/sse`,
                    headers: { Authorization: `Bearer ${createdKey}` },
                  },
                }, null, 2);
                return (
                  <div className="mt-3 space-y-4">
                    <div>
                      <p className="text-xs text-amber-300/60 mb-1.5 font-medium">Claude Desktop <span className="font-normal">(claude_desktop_config.json → mcpServers)</span></p>
                      <div className="relative">
                        <pre className="text-xs font-mono bg-black/40 rounded p-3 overflow-x-auto text-green-400 whitespace-pre-wrap">{claudeSnippet}</pre>
                        <Button
                          size="sm"
                          variant="outline"
                          className="absolute top-2 right-2 gap-1 text-xs h-7"
                          onClick={() => {
                            navigator.clipboard.writeText(claudeSnippet).then(() =>
                              toast({ title: 'Copied!', description: 'Claude Desktop config copied.' })
                            );
                          }}
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </Button>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-amber-300/60 mb-1.5 font-medium">Cursor <span className="font-normal">(Settings → MCP)</span></p>
                      <div className="relative">
                        <pre className="text-xs font-mono bg-black/40 rounded p-3 overflow-x-auto text-green-400 whitespace-pre-wrap">{cursorSnippet}</pre>
                        <Button
                          size="sm"
                          variant="outline"
                          className="absolute top-2 right-2 gap-1 text-xs h-7"
                          onClick={() => {
                            navigator.clipboard.writeText(cursorSnippet).then(() =>
                              toast({ title: 'Copied!', description: 'Cursor MCP config copied.' })
                            );
                          }}
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
            <Button variant="ghost" size="sm" className="mt-2 text-muted-foreground" onClick={() => { setCreatedKey(null); setShowMcpBlock(false); }}>
              I've saved it, dismiss
            </Button>
          </div>
        )}

        {/* Keys list */}
        <div className="rounded-lg border border-border bg-card">
          {isLoading ? (
            <div className="p-8 text-center text-muted-foreground text-sm">Loading keys…</div>
          ) : !data?.keys.length ? (
            <div className="p-12 text-center">
              <Key className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="font-medium">No API keys yet</p>
              <p className="text-sm text-muted-foreground mt-1">
                Create a key to start using the API programmatically.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {data.keys.map((k) => (
                <li key={k.id} className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{k.label}</p>
                    <p className="text-sm text-muted-foreground font-mono mt-0.5">
                      {k.keyPrefix}…
                    </p>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                      <span>Created {formatDate(k.createdAt)}</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Last used: {formatDate(k.lastUsedAt)}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => setRevokingId(k.id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Usage docs */}
        <div className="mt-8 rounded-lg border border-border bg-card p-5">
          <h2 className="font-semibold mb-3">Using the API</h2>
          <p className="text-sm text-muted-foreground mb-3">
            Pass your API key as a <code className="bg-muted px-1 rounded">Bearer</code> token in the <code className="bg-muted px-1 rounded">Authorization</code> header.
            Tokens are deducted from your account balance the same way as the web UI.
          </p>
          <pre className="text-xs font-mono bg-black/40 rounded p-4 overflow-x-auto text-green-400 whitespace-pre-wrap">
{`curl -X POST https://<your-domain>/api/spend-token \\
  -H "Authorization: Bearer svk_your_key_here"

# Vectorize via API
curl -X POST https://<your-domain>/api/vectorize \\
  -H "Authorization: Bearer svk_your_key_here" \\
  -F "image=@photo.png" \\
  -F "palette=color" \\
  --output result.svg`}
          </pre>
        </div>

        {/* MCP connection — always-visible */}
        {(() => {
          const origin = window.location.origin;
          const sseUrl = `${origin}/api/mcp/sse`;
          const claudeSnippet = JSON.stringify({
            mcpServers: {
              'svg-vectorizer': {
                url: sseUrl,
                headers: { Authorization: 'Bearer <your-api-key>' },
              },
            },
          }, null, 2);
          const cursorSnippet = JSON.stringify({
            'svg-vectorizer': {
              url: sseUrl,
              headers: { Authorization: 'Bearer <your-api-key>' },
            },
          }, null, 2);
          const copySnippet = (text: string, label: string) => {
            navigator.clipboard.writeText(text).then(() =>
              toast({ title: 'Copied!', description: `${label} config copied.` })
            );
          };
          return (
            <div className="mt-6 rounded-lg border border-border bg-card p-5">
              <h2 className="font-semibold mb-1">Use with Claude Desktop / Cursor</h2>
              <p className="text-sm text-muted-foreground mb-4">
                Connect via MCP (Model Context Protocol) to vectorize images directly inside your AI client.
                Replace <code className="bg-muted px-1 rounded">&lt;your-api-key&gt;</code> with one of your keys above.
              </p>

              {/* SSE endpoint URL */}
              <div className="mb-4">
                <p className="text-xs text-muted-foreground font-medium mb-1.5">SSE endpoint</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded bg-black/40 px-3 py-2 text-sm font-mono text-green-400 break-all">
                    {sseUrl}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1.5"
                    onClick={() => navigator.clipboard.writeText(sseUrl).then(() =>
                      toast({ title: 'Copied!', description: 'Endpoint URL copied.' })
                    )}
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </Button>
                </div>
              </div>

              {/* Claude Desktop snippet */}
              <div className="mb-4">
                <p className="text-xs text-muted-foreground font-medium mb-1.5">
                  Claude Desktop <span className="font-normal">(claude_desktop_config.json → mcpServers)</span>
                </p>
                <div className="relative">
                  <pre className="text-xs font-mono bg-black/40 rounded p-3 overflow-x-auto text-green-400 whitespace-pre-wrap pr-20">{claudeSnippet}</pre>
                  <Button
                    size="sm"
                    variant="outline"
                    className="absolute top-2 right-2 gap-1 text-xs h-7"
                    onClick={() => copySnippet(claudeSnippet, 'Claude Desktop')}
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </Button>
                </div>
              </div>

              {/* Cursor snippet */}
              <div>
                <p className="text-xs text-muted-foreground font-medium mb-1.5">
                  Cursor <span className="font-normal">(Settings → MCP)</span>
                </p>
                <div className="relative">
                  <pre className="text-xs font-mono bg-black/40 rounded p-3 overflow-x-auto text-green-400 whitespace-pre-wrap pr-20">{cursorSnippet}</pre>
                  <Button
                    size="sm"
                    variant="outline"
                    className="absolute top-2 right-2 gap-1 text-xs h-7"
                    onClick={() => copySnippet(cursorSnippet, 'Cursor')}
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </Button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Create key dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create API key</DialogTitle>
            <DialogDescription>
              Give your key a label so you can identify it later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <Label htmlFor="key-label">Label</Label>
              <Input
                id="key-label"
                placeholder="e.g. MCP Server, Local script…"
                value={newKeyLabel}
                onChange={(e) => setNewKeyLabel(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') createMutation.mutate(newKeyLabel || 'My API Key'); }}
                maxLength={80}
              />
            </div>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setShowCreateDialog(false)}>Cancel</Button>
              <Button
                onClick={() => createMutation.mutate(newKeyLabel || 'My API Key')}
                disabled={createMutation.isPending}
              >
                {createMutation.isPending ? 'Creating…' : 'Create key'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Revoke confirm dialog */}
      <Dialog open={revokingId !== null} onOpenChange={(open) => { if (!open) setRevokingId(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke API key?</DialogTitle>
            <DialogDescription>
              This key will stop working immediately and cannot be recovered.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 justify-end mt-2">
            <Button variant="outline" onClick={() => setRevokingId(null)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => revokingId !== null && revokeMutation.mutate(revokingId)}
              disabled={revokeMutation.isPending}
            >
              {revokeMutation.isPending ? 'Revoking…' : 'Revoke key'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
