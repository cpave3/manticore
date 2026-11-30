import { describe, expect, it, vi } from 'vitest';
import { getDb } from '../../src/db/client.js';
import proxyApp from '../../src/routes/proxy.js';
import { withFreshDb } from '../helpers/db.js';
import { makeClient, makeUpstream } from '../helpers/factories.js';

// Codex says how much of a prompt its cache served. Clients read that from
// the chat-completions usage, streaming or not.

vi.mock('../../src/services/chatgpt-codex-auth.js', () => ({
  getFreshChatGPTCodexCredentials: async () => ({
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    accountId: 'acc_123',
    expiresAt: new Date(Date.now() + 3600_000),
  }),
}));

vi.mock('../../src/tokenizer/index.js', () => ({
  countPromptTokens: vi.fn().mockResolvedValue(4),
  countCompletionTokens: vi.fn().mockResolvedValue(2),
  getStreamCounter: vi.fn().mockResolvedValue({ feed: vi.fn(), total: vi.fn().mockReturnValue(0) }),
}));

/** The usage a client receives when Codex reports `codexUsage`. */
async function clientUsage(stream: boolean, codexUsage: Record<string, unknown>) {
  const db = getDb();
  const client = await makeClient(db);
  await makeUpstream(db, { name: 'codex', type: 'chatgpt-codex' });
  const completed = { type: 'response.completed', response: { status: 'completed', usage: codexUsage } };
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(`data: ${JSON.stringify(completed)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } }),
  );
  try {
    const response = await proxyApp.request('/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${client.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'codex/gpt-5.6-sol', stream, messages: [{ role: 'user', content: 'review this' }] }),
    });
    const body = await response.text();
    // The request log is written when the stream finishes.
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (!stream) return JSON.parse(body).usage;
    return body
      .split('\n\n')
      .map((event) => event.replace(/^data: /, '').trim())
      .filter((data) => data && data !== '[DONE]')
      .map((data) => JSON.parse(data))
      .find((chunk) => chunk.usage)?.usage;
  } finally {
    fetchSpy.mockRestore();
  }
}

describe('Codex prompt cache usage', () => {
  it.each([true, false])('reports the tokens Codex read from its cache (stream=%s)', async (stream) => {
    await withFreshDb(async () => {
      const usage = await clientUsage(stream, {
        input_tokens: 2100,
        output_tokens: 5,
        input_tokens_details: { cached_tokens: 1920 },
      });
      expect(usage).toEqual({
        prompt_tokens: 2100,
        completion_tokens: 5,
        total_tokens: 2105,
        prompt_tokens_details: { cached_tokens: 1920 },
      });
    });
  });

  it('leaves the cache out when Codex does not report it', async () => {
    await withFreshDb(async () => {
      const usage = await clientUsage(true, { input_tokens: 9, output_tokens: 4 });
      expect(usage).toEqual({ prompt_tokens: 9, completion_tokens: 4, total_tokens: 13 });
    });
  });
});
