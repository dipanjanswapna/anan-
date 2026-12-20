import { json, urlencoded, type ErrorRequestHandler, type NextFunction, type Request, type RequestHandler, type Response } from "express";

/**
 * Request-body size limits and upload concurrency (KI-076).
 *
 * The API used to parse every JSON and URL-encoded body with a 16 MB limit and
 * no cap on how many such requests ran at once. One process could hold many
 * large buffers and run out of memory. Now:
 *
 * - ordinary requests are limited to 1 MB (API_BODY_LIMIT);
 * - only the known upload routes get a larger, explicit limit;
 * - only a fixed number of upload bodies are accepted at one time per process
 *   (API_UPLOAD_MAX_CONCURRENCY). Extra uploads get 503 before the body is read.
 *
 * S3 object storage uploads (product images and Social Studio when S3 is set)
 * still go directly from the browser to storage and never pass through this
 * parser. The routes here are the local-driver and chat/CMS upload paths.
 */
const MB = 1024 * 1024;

export const DEFAULT_GLOBAL_BODY_LIMIT = "1mb";
export const DEFAULT_UPLOAD_CONCURRENCY = 4;

export type UploadRouteRule = {
  name: string;
  method: "POST";
  pattern: RegExp;
  limitBytes: number;
  limitLabel: string;
};

/**
 * Per-route limits leave room for the JSON wrapper and metadata around the
 * file payload. Each value is derived from the route's own service cap:
 * - store logo/banner: 5 MB file -> ~6.7 MB base64, DTO cap 9 MB, limit 10 MB;
 * - chat attachment: 12 MB file -> ~16 MB base64, limit 18 MB;
 * - CMS media: 12 MB video -> ~16 MB base64, limit 18 MB;
 * - Social compose/story: 15 MB data field per item, limit 18 MB total.
 */
export const UPLOAD_ROUTES: readonly UploadRouteRule[] = [
  {
    name: "media-asset-upload",
    method: "POST",
    pattern: /^\/api\/v1\/media\/assets\/upload\/?$/,
    limitBytes: 14 * MB,
    limitLabel: "14mb",
  },
  {
    name: "seller-store-inline-upload",
    method: "POST",
    pattern: /^\/api\/v1\/sellers\/me\/store\/upload\/?$/,
    limitBytes: 14 * MB,
    limitLabel: "14mb",
  },
  {
    name: "product-image-direct-stream",
    method: "POST",
    pattern: /^\/api\/v1\/(?:sellers\/me|admin)\/products\/[^/]+\/images\/direct\/stream\/?$/,
    limitBytes: 14 * MB,
    limitLabel: "14mb",
  },
  {
    name: "store-media",
    method: "POST",
    pattern: /^\/api\/v1\/sellers\/me\/store\/media\/?$/,
    limitBytes: 10 * MB,
    limitLabel: "10mb",
  },
  {
    name: "chat-attachment",
    method: "POST",
    pattern: /^\/api\/v1\/chat\/attachments\/?$/,
    limitBytes: 18 * MB,
    limitLabel: "18mb",
  },
  {
    name: "cms-media-upload",
    method: "POST",
    pattern: /^\/api\/v1\/cms\/admin\/media\/?$/,
    limitBytes: 18 * MB,
    limitLabel: "18mb",
  },
  {
    name: "cms-media-replace",
    method: "POST",
    pattern: /^\/api\/v1\/cms\/admin\/media\/[^/]+\/replace\/?$/,
    limitBytes: 18 * MB,
    limitLabel: "18mb",
  },
  {
    name: "social-compose",
    method: "POST",
    pattern: /^\/api\/v1\/creators\/me\/posts\/compose\/?$/,
    limitBytes: 18 * MB,
    limitLabel: "18mb",
  },
  {
    name: "social-story",
    method: "POST",
    pattern: /^\/api\/v1\/creators\/me\/stories\/?$/,
    limitBytes: 18 * MB,
    limitLabel: "18mb",
  },
];

export function uploadRouteFor(
  method: string | undefined,
  rawPath: string | undefined,
  rules: readonly UploadRouteRule[] = UPLOAD_ROUTES,
): UploadRouteRule | null {
  if (!method || !rawPath) return null;
  const path = rawPath.split("?")[0];
  const upper = method.toUpperCase();
  return rules.find((rule) => rule.method === upper && rule.pattern.test(path)) ?? null;
}

/** Counts upload bodies currently in flight in this process. */
export class UploadConcurrencyGate {
  private active = 0;

  constructor(private readonly maxConcurrent: number) {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
      throw new Error("Upload concurrency must be a positive integer.");
    }
  }

  get inFlight(): number {
    return this.active;
  }

  get limit(): number {
    return this.maxConcurrent;
  }

  tryAcquire(): boolean {
    if (this.active >= this.maxConcurrent) return false;
    this.active += 1;
    return true;
  }

  release(): void {
    if (this.active > 0) this.active -= 1;
  }
}

/**
 * Reject an upload before its body is parsed when the process is already at
 * the upload concurrency cap. The slot is released on response finish, close
 * or request abort, so an aborted upload cannot leak a slot.
 */
export function createUploadGateMiddleware(
  gate: UploadConcurrencyGate,
  rules: readonly UploadRouteRule[] = UPLOAD_ROUTES,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!uploadRouteFor(req.method, req.path, rules)) {
      next();
      return;
    }
    if (!gate.tryAcquire()) {
      res.setHeader("Retry-After", "1");
      res.status(503).json({
        message: "Too many uploads in progress. Please try again shortly.",
        retryAfterSeconds: 1,
      });
      return;
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      gate.release();
    };
    res.once("finish", release);
    res.once("close", release);
    req.once("aborted", release);
    next();
  };
}

export type RequestBodyLimitOptions = {
  globalLimit?: string;
  maxConcurrentUploads?: number;
  uploadRules?: readonly UploadRouteRule[];
};

/**
 * Register the upload gate, upload-specific JSON parsers, the small global
 * JSON/urlencoded parsers and a clean JSON error response for 413/400.
 * Must be called before any Nest route or other body parser is registered.
 */
export function installRequestBodyLimits(
  app: { use: (...args: any[]) => any },
  options: RequestBodyLimitOptions = {},
): UploadConcurrencyGate {
  const globalLimit = options.globalLimit ?? DEFAULT_GLOBAL_BODY_LIMIT;
  const rules = options.uploadRules ?? UPLOAD_ROUTES;
  const gate = new UploadConcurrencyGate(options.maxConcurrentUploads ?? DEFAULT_UPLOAD_CONCURRENCY);
  const parsers = new Map<UploadRouteRule, RequestHandler>();

  app.use(createUploadGateMiddleware(gate, rules));
  app.use((req: Request, res: Response, next: NextFunction) => {
    const rule = uploadRouteFor(req.method, req.path, rules);
    if (!rule) {
      next();
      return;
    }
    let parser = parsers.get(rule);
    if (!parser) {
      parser = json({ limit: rule.limitBytes });
      parsers.set(rule, parser);
    }
    parser(req, res, next);
  });
  app.use(json({ limit: globalLimit }));
  app.use(urlencoded({ extended: true, limit: globalLimit }));

  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    const status = typeof error?.status === "number" ? error.status : undefined;
    if (status === 413) {
      res.status(413).json({ message: "Request body is too large." });
      return;
    }
    if (status === 400 && error?.type === "entity.parse.failed") {
      res.status(400).json({ message: "Request body is not valid JSON." });
      return;
    }
    next(error);
  };
  app.use(errorHandler);
  return gate;
}
