import { describe, expect, it } from 'vitest';
import {
  HttpAuthConfigError,
  bearerAuthResponse,
  isAuthorized,
  isLoopbackHost,
  resolveHttpAuth,
} from './http-auth.js';

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('resolveHttpAuth', () => {
  it('ループバックでトークンが無ければ、認証しない', () => {
    for (const h of ['127.0.0.1', '::1', '[::1]', 'localhost', 'LOCALHOST'])
      expect(resolveHttpAuth(h, {})).toEqual({ token: undefined });
  });

  it('ループバック以外でトークンが無ければ、起動させない', () => {
    for (const h of ['0.0.0.0', '::', '192.168.1.10', 'example.com'])
      expect(() => resolveHttpAuth(h, {})).toThrow(HttpAuthConfigError);
    expect(() => resolveHttpAuth('0.0.0.0', { S1000D_HTTP_TOKEN: '   ' })).toThrow(
      /S1000D_HTTP_TOKEN/,
    );
  });

  it('短いトークンは断り、メッセージにトークンを書かない', () => {
    let message = '';
    try {
      resolveHttpAuth('0.0.0.0', { S1000D_HTTP_TOKEN: 'shortsecret' });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/at least 16/);
    expect(message).not.toContain('shortsecret');
  });

  it('トークンがあれば、どのアドレスでも使う', () => {
    expect(resolveHttpAuth('0.0.0.0', { S1000D_HTTP_TOKEN: TOKEN }).token).toBe(TOKEN);
    expect(resolveHttpAuth('127.0.0.1', { S1000D_HTTP_TOKEN: ` ${TOKEN} ` }).token).toBe(TOKEN);
  });

  it('isLoopbackHost', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
  });
});

describe('bearerAuthResponse', () => {
  const req = (authorization?: string) =>
    new Request('http://127.0.0.1/mcp', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
    });

  it('トークンを決めていなければ、そのまま通す', () => {
    expect(bearerAuthResponse(req(), {})).toBeUndefined();
  });

  it('一致する Bearer だけを通し、それ以外は 401', async () => {
    const auth = { token: TOKEN };
    expect(bearerAuthResponse(req(`Bearer ${TOKEN}`), auth)).toBeUndefined();
    expect(bearerAuthResponse(req(`bearer  ${TOKEN}`), auth)).toBeUndefined();
    for (const h of [undefined, `Bearer ${TOKEN}x`, `Basic ${TOKEN}`, TOKEN, 'Bearer ']) {
      const r = bearerAuthResponse(req(h), auth);
      expect(r?.status).toBe(401);
      expect(r?.headers.get('www-authenticate')).toBe('Bearer');
      expect(await r!.text()).not.toContain(TOKEN);
    }
  });

  it('isAuthorized は長さの違う値でも例外にしない', () => {
    expect(isAuthorized('Bearer a', TOKEN)).toBe(false);
    expect(isAuthorized(null, TOKEN)).toBe(false);
  });
});
