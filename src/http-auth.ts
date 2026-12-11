/**
 * Streamable HTTP で起動したときの認証（4 つの MCP サーバーの http.ts で共通に使う）。
 *
 * - 環境変数 S1000D_HTTP_TOKEN にトークンがあれば、MCP のエンドポイントへの要求に `Authorization: Bearer <トークン>` を求める
 *   （束縛するアドレスによらない）。
 * - ループバック（127.0.0.1・::1・localhost）以外に束縛するときは、トークンを必須にする。無ければ起動しない。
 *   ループバック以外では Host・Origin の検査が効かない（許すホスト名を決められない）ため、認証なしでは
 *   ネットワークのどこからでも全ツールを呼べてしまう。
 *
 * トークンは標準エラー・応答のどこにも書かない。比べるときは長さによらず同じ時間で比べる。
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const HTTP_TOKEN_ENV = 'S1000D_HTTP_TOKEN';
/** トークンの最短の長さ（文字数）。推測できる短い値を断る */
export const HTTP_TOKEN_MIN_LENGTH = 16;

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost', '0:0:0:0:0:0:0:1']);

/** 束縛するアドレスがループバックか */
export function isLoopbackHost(host: string): boolean {
  return LOOPBACK.has(host.replace(/^\[|\]$/g, '').toLowerCase());
}

/** 起動できない設定（トークンが無い・短い）。メッセージにトークンは入れない */
export class HttpAuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HttpAuthConfigError';
  }
}

export interface HttpAuth {
  /** 求めるトークン。undefined なら認証しない（ループバックでトークンを決めなかったとき） */
  token?: string;
}

/**
 * 束縛するアドレスと環境変数から、認証の設定を決める。起動できない設定なら HttpAuthConfigError を投げる
 */
export function resolveHttpAuth(host: string, env: NodeJS.ProcessEnv = process.env): HttpAuth {
  const raw = env[HTTP_TOKEN_ENV];
  const token = raw?.trim() ? raw.trim() : undefined;
  if (token !== undefined && token.length < HTTP_TOKEN_MIN_LENGTH)
    throw new HttpAuthConfigError(
      `${HTTP_TOKEN_ENV} must be at least ${HTTP_TOKEN_MIN_LENGTH} characters (for example, the output of "openssl rand -hex 32").`,
    );
  if (token === undefined && !isLoopbackHost(host))
    throw new HttpAuthConfigError(
      `Refusing to listen on ${host} without authentication. Binding to an address other than loopback ` +
        `(127.0.0.1, ::1, localhost) lets anyone who can reach it call every tool. Set ${HTTP_TOKEN_ENV} ` +
        `(at least ${HTTP_TOKEN_MIN_LENGTH} characters) so that clients must send "Authorization: Bearer <token>", ` +
        'or bind to loopback and put an authenticating reverse proxy in front.',
    );
  return { token };
}

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** 要求の Authorization ヘッダーが Bearer のトークンと一致するか */
export function isAuthorized(authorization: string | null | undefined, token: string): boolean {
  if (!authorization) return false;
  const m = /^Bearer[ \t]+(.+)$/i.exec(authorization.trim());
  if (!m) return false;
  return timingSafeEqual(digest(m[1]!.trim()), digest(token));
}

/**
 * 認証に失敗した要求への応答（401）。通ったとき・認証しないときは undefined
 */
export function bearerAuthResponse(request: Request, auth: HttpAuth): Response | undefined {
  if (auth.token === undefined) return undefined;
  if (isAuthorized(request.headers.get('authorization'), auth.token)) return undefined;
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: send "Authorization: Bearer <token>".' },
      id: null,
    }),
    {
      status: 401,
      headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer' },
    },
  );
}
