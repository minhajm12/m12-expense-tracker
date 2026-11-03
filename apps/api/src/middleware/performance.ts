import { Request, Response, NextFunction } from 'express';

const SLOW_REQUEST_THRESHOLD_MS = 500;

/**
 * Lightweight, safe performance timing middleware.
 * - Adds standard X-Response-Time header to all HTTP responses.
 * - Logs non-sensitive performance warnings if any endpoint exceeds threshold.
 * - Strictly avoids logging passwords, tokens, query parameters with sensitive info, or bodies.
 */
export function performanceMonitor(req: Request, res: Response, next: NextFunction): void {
  const start = performance.now();

  res.on('finish', () => {
    const duration = performance.now() - start;
    const roundedMs = Math.round(duration * 10) / 10;

    // Log diagnostic warning for unusually slow operations
    if (duration > SLOW_REQUEST_THRESHOLD_MS) {
      // Sanitize route path: do not log query string with potential user inputs
      const sanitizedPath = req.baseUrl ? `${req.baseUrl}${req.path}` : req.path;
      console.warn(
        `⚠️ [Performance Warning] Slow Endpoint: ${req.method} ${sanitizedPath} took ${roundedMs}ms (status: ${res.statusCode})`
      );
    }
  });

  // Inject response time header before headers are sent
  const originalEnd = res.end;
  res.end = function (...args: any[]) {
    const duration = Math.round((performance.now() - start) * 10) / 10;
    if (!res.headersSent) {
      res.setHeader('X-Response-Time', `${duration}ms`);
    }
    return (originalEnd as any).apply(this, args);
  };

  next();
}
