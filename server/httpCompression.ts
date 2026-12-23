import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

export type CompressionEncoding = 'br' | 'gzip';

export function pickEncoding(header: string | undefined): CompressionEncoding | null {
  if (!header) return null;
  const accepted = new Map<string, number>();
  for (const part of header.split(',')) {
    const [rawToken, ...params] = part.trim().toLowerCase().split(';');
    const token = rawToken.trim();
    if (!token) continue;
    let q = 1;
    for (const param of params) {
      const [key, value] = param.trim().split('=');
      if (key === 'q') {
        const parsed = Number(value);
        q = Number.isFinite(parsed) ? parsed : 0;
      }
    }
    if (q > 0) accepted.set(token, q);
  }
  const br = accepted.get('br');
  const gzip = accepted.get('gzip');
  if (br === undefined && gzip === undefined) return null;
  if (br !== undefined && gzip !== undefined) return br >= gzip ? 'br' : 'gzip';
  return br !== undefined ? 'br' : 'gzip';
}

export function compressBuffer(buffer: Buffer, encoding: CompressionEncoding): Buffer {
  if (encoding === 'br') {
    return zlib.brotliCompressSync(buffer, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
    });
  }
  return zlib.gzipSync(buffer, { level: 9 });
}

const COMPRESSIBLE_EXTS = new Set([
  '.js',
  '.mjs',
  '.css',
  '.html',
  '.htm',
  '.svg',
  '.json',
  '.xml',
  '.txt',
]);

const STATIC_CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

export function isCompressibleFile(filePath: string): boolean {
  return COMPRESSIBLE_EXTS.has(path.extname(filePath).toLowerCase());
}

export function staticContentType(filePath: string): string {
  return STATIC_CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

export function jsonCompressionMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const encoding = pickEncoding(req.headers['accept-encoding']);
  if (!encoding || req.method === 'HEAD') {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  res.json = ((body?: unknown) => {
    if (res.headersSent || body === undefined) {
      return originalJson(body);
    }
    let buffer: Buffer;
    try {
      buffer = Buffer.from(JSON.stringify(body));
    } catch {
      return originalJson(body);
    }
    if (buffer.length < 1024) {
      return originalJson(body);
    }
    const compressed = compressBuffer(buffer, encoding);
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', String(compressed.length));
    res.end(compressed);
    return res;
  }) as Response['json'];
  next();
}

interface CompressedAsset {
  br: Buffer;
  gzip: Buffer;
  size: number;
  mtimeMs: number;
}

export interface PrecompressedStatic {
  warm: () => void;
  middleware: (req: Request, res: Response, next: NextFunction) => void;
  sendIndex: (req: Request, res: Response) => boolean;
}

export function createPrecompressedStatic(distDir: string): PrecompressedStatic {
  const cache = new Map<string, CompressedAsset>();

  const addFile = (relativePath: string): void => {
    const absolutePath = path.join(distDir, relativePath);
    if (!isCompressibleFile(relativePath)) return;
    try {
      const stat = fs.statSync(absolutePath);
      if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return;
      const raw = fs.readFileSync(absolutePath);
      cache.set(relativePath, {
        br: compressBuffer(raw, 'br'),
        gzip: compressBuffer(raw, 'gzip'),
        size: raw.length,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      // Arquivo ausente ou ilegível: cai no fluxo normal do express.static.
    }
  };

  const walk = (dir: string, prefix = ''): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
      else if (entry.isFile()) addFile(rel);
    }
  };

  const warm = (): void => {
    cache.clear();
    walk(distDir);
  };

  const resolveRelative = (pathname: string): string | null => {
    let relative: string;
    if (pathname === '/' || pathname === '/index.html') {
      relative = 'index.html';
    } else if (!path.extname(pathname)) {
      return null;
    } else {
      relative = pathname.replace(/^\/+/, '');
    }
    const resolved = path.resolve(distDir, relative);
    if (resolved !== distDir && !resolved.startsWith(`${distDir}${path.sep}`)) return null;
    return relative;
  };

  const serve = (req: Request, res: Response, relative: string, encoding: CompressionEncoding): boolean => {
    let entry = cache.get(relative);
    if (!entry) {
      addFile(relative);
      entry = cache.get(relative);
    }
    if (!entry) return false;
    const body = encoding === 'br' ? entry.br : entry.gzip;
    const isHashedAsset = relative.startsWith('assets/');
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Type', staticContentType(relative));
    res.setHeader('Content-Length', String(body.length));
    res.setHeader('Cache-Control', isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.status(200);
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    res.end(body);
    return true;
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.headers.range) {
      next();
      return;
    }
    const encoding = pickEncoding(req.headers['accept-encoding']);
    if (!encoding) {
      next();
      return;
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.originalUrl, 'http://localhost').pathname);
    } catch {
      next();
      return;
    }
    const relative = resolveRelative(pathname);
    if (!relative) {
      next();
      return;
    }
    if (serve(req, res, relative, encoding)) return;
    next();
  };

  const sendIndex = (req: Request, res: Response): boolean => {
    const encoding = pickEncoding(req.headers['accept-encoding']);
    if (!encoding) return false;
    return serve(req, res, 'index.html', encoding);
  };

  return { warm, middleware, sendIndex };
}

export function staticCacheHeaders(distDir: string): (res: Response, filePath: string) => void {
  return (res, filePath) => {
    const relative = path.relative(distDir, filePath).split(path.sep).join('/');
    if (relative.startsWith('assets/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (relative.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
    if (isCompressibleFile(relative)) {
      res.setHeader('Vary', 'Accept-Encoding');
    }
  };
}
