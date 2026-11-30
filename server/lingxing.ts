import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import type { SalesClient } from './sales.ts';

// LingXing's MCP endpoint, called directly (JSON-RPC over HTTP). It exposes three tools: help, search
// (a business tool's parameter schema) and action (runs it); action is only accepted after search.
// data/lingxing.json (not committed): { "url": "https://openmcp.lingxing.com/...", "key": "..." }
export function lingxingConfig(dataDir: string): { url: string; key: string } | null {
  const file = path.join(dataDir, 'lingxing.json');
  if (!existsSync(file)) return null;
  const { url, key } = JSON.parse(readFileSync(file, 'utf8'));
  return typeof url === 'string' && /^https:\/\//.test(url) && typeof key === 'string' && key ? { url, key } : null;
}

const lingxingHost = 'https://openmcp.lingxing.com/';
// What a user pastes in the settings: LingXing's whole MCP config JSON, or just a new key (keeping the url).
export function parseLingxingInput(text: string, current: { url: string; key: string } | null): { url: string; key: string } {
  const value = text.trim(); let config: { url: string; key: string } | null = null;
  if (value.startsWith('{')) {
    try {
      const parsed = JSON.parse(value);
      const server: any = parsed?.mcpServers ? Object.values(parsed.mcpServers)[0] : parsed;
      const key = server?.headers?.['X-Mcp-Key'] ?? server?.key;
      if (typeof server?.url === 'string' && typeof key === 'string') config = { url: server.url.trim(), key: key.trim() };
    } catch { config = null; }
  } else if (current && /^[\w.-]{6,200}$/.test(value)) config = { url: current.url, key: value };
  if (!config || !config.key || !config.url.startsWith(lingxingHost)) throw new Error('领星配置格式不正确：请粘贴领星提供的完整 MCP 配置，或只粘贴新密钥');
  return config;
}
export function saveLingxingConfig(dataDir: string, config: { url: string; key: string }) {
  const file = path.join(dataDir, 'lingxing.json'); const temp = `${file}.tmp`;
  writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 }); renameSync(temp, file);
}

// Only reading tools are ever called from here.
const readTools = new Set(['get_my_sids', 'query_product_performance_asin_lists', 'get_multi_platform_shop_list', 'platform_walmart_product_analysis_list', 'platform_v2_page_list', 'get_fba_shipment_list', 'get_fba_stock_list']);

// LingXing allows 100 MCP tool calls per user per minute. Leave room for other clients.
let toolQueue = Promise.resolve();
let nextToolAt = 0;
let limitedUntil = 0;
const limitMessage = '领星接口已限流，请稍后重试';
function rateLimited(code: unknown, message: unknown) {
  return ['429', '103', '3001008'].includes(String(code)) || /too many requests|requests? too frequent|rate[ -]?limit|请求(?:过于|太)频繁|限流/i.test(String(message ?? ''));
}
function pauseForLimit(retryAfter?: string | null) {
  const now = Date.now();
  const retryAt = !retryAfter ? 0 : /^\d+$/.test(retryAfter) ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter);
  limitedUntil = Math.max(limitedUntil, now + 60000, Number.isFinite(retryAt) ? retryAt : 0);
  return new Error(limitMessage);
}
function scheduleTool<T>(run: () => Promise<T>, signal?: AbortSignal) {
  const task = toolQueue.then(async () => {
    signal?.throwIfAborted();
    if (Date.now() < limitedUntil) throw new Error(limitMessage);
    const wait = nextToolAt - Date.now();
    if (wait > 0) await delay(wait, undefined, { signal });
    if (Date.now() < limitedUntil) throw new Error(limitMessage);
    nextToolAt = Date.now() + 1000;
    return run();
  });
  toolQueue = task.then(() => {}, () => {});
  if (!signal) return task;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    void task.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}

export class LingXing implements SalesClient {
  private session: string | null = null; private id = 0; private searched = new Set<string>();
  private config: { url: string; key: string }; private fetchImpl: typeof fetch;
  private readonly signal?: AbortSignal;
  constructor(config: { url: string; key: string }, fetchImpl: typeof fetch = fetch, signal?: AbortSignal) { this.config = config; this.fetchImpl = fetchImpl; this.signal = signal; }
  private async rpc(method: string, params: unknown, notify = false): Promise<any> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'X-Mcp-Key': this.config.key };
    if (this.session) headers['Mcp-Session-Id'] = this.session;
    const timeout = AbortSignal.timeout(60000);
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout;
    const response = await this.fetchImpl(this.config.url, { method: 'POST', headers, body: JSON.stringify(notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++this.id, method, params }), signal });
    if (response.status === 429) throw pauseForLimit(response.headers.get('Retry-After'));
    if (response.status === 401 || response.status === 403) throw new Error('领星密钥无效或已过期，请在“采集设置”里更新');
    this.session = response.headers.get('mcp-session-id') || this.session;
    const text = await response.text();
    if (notify) return null;
    const body = text.trimStart().startsWith('{') ? text : text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('');
    let message: any; try { message = JSON.parse(body); } catch { throw new Error(`领星接口返回异常（HTTP ${response.status}）：${text.slice(0, 120)}`); }
    if (message.error) {
      if (rateLimited(message.error.code, message.error.message)) throw pauseForLimit(response.headers.get('Retry-After'));
      throw new Error(`领星接口错误：${message.error.message || JSON.stringify(message.error).slice(0, 120)}`);
    }
    return message.result;
  }
  private tool(name: string, args: Record<string, unknown>) {
    return scheduleTool(async () => {
      const result = await this.rpc('tools/call', { name, arguments: args });
      const text = result?.content?.[0]?.text ?? '';
      let outer: any;
      try { outer = JSON.parse(text); }
      catch {
        if (rateLimited(undefined, text)) throw pauseForLimit();
        throw new Error(`领星返回异常：${String(text).slice(0, 160)}`);
      }
      if (rateLimited(outer.code, outer.msg ?? outer.message) || rateLimited(outer.data?.code, outer.data?.msg ?? outer.data?.message)) throw pauseForLimit();
      if (outer.code !== 1 && outer.success !== true) throw new Error(`领星返回失败：${outer.msg || String(text).slice(0, 160)}`);
      return outer.data;
    }, this.signal);
  }
  private async connect() {
    this.signal?.throwIfAborted();
    if (Date.now() < limitedUntil) throw new Error(limitMessage);
    if (this.session) return;
    await this.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'asin-diary', version: '1' } });
    await this.rpc('notifications/initialized', {}, true);
  }
  // Runs a LingXing business tool and returns its payload ({ list, total, … }).
  async call(toolId: string, params: Record<string, unknown>) {
    if (!readTools.has(toolId)) throw new Error(`不允许调用领星工具 ${toolId}`);
    await this.connect();
    if (!this.searched.has(toolId)) { await this.tool('search', { toolId }); this.searched.add(toolId); }
    const data = await this.tool('action', { toolId, params });
    return data?.data ?? data;
  }
}
