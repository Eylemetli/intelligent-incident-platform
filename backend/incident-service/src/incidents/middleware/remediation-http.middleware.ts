import * as bodyParser from 'body-parser';
import type { NextFunction, Request, Response } from 'express';

export const REMEDIATION_ROUTE_PREFIX = '/internal/remediations';
const MAX_BODY_BYTES = 100 * 1024;
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export function isRemediationPath(path: string): boolean {
  const normalized = path.toLowerCase();
  return (
    normalized === REMEDIATION_ROUTE_PREFIX ||
    normalized.startsWith(`${REMEDIATION_ROUTE_PREFIX}/`)
  );
}

function hasRequestBody(req: Request): boolean {
  const transferEncoding = req.headers['transfer-encoding'];
  if (Array.isArray(transferEncoding)) {
    if (transferEncoding.some((v) => v.trim().length > 0)) {
      return true;
    }
  } else if (
    typeof transferEncoding === 'string' &&
    transferEncoding.trim().length > 0
  ) {
    return true;
  }

  const contentLength = req.headers['content-length'];
  if (contentLength === undefined) {
    return false;
  }
  if (Array.isArray(contentLength)) {
    return true;
  }
  const parsed = Number(contentLength);
  return !Number.isFinite(parsed) || parsed > 0;
}

function isIdentityContentEncoding(
  contentEncoding: string | string[] | undefined,
): boolean {
  if (contentEncoding === undefined) {
    return true;
  }
  if (typeof contentEncoding !== 'string') {
    return false;
  }
  return contentEncoding.trim().toLowerCase() === 'identity';
}

function isValidJsonContentType(
  contentTypeHeader: string | string[] | undefined,
): boolean {
  if (typeof contentTypeHeader !== 'string') {
    return false;
  }
  const parts = contentTypeHeader.split(';');
  const mediaType = parts[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return false;
  }

  let seenCharset = false;
  for (let i = 1; i < parts.length; i += 1) {
    const param = parts[i].trim();
    if (param.length === 0) {
      return false;
    }
    const eqIndex = param.indexOf('=');
    if (eqIndex <= 0) {
      return false;
    }
    const key = param.slice(0, eqIndex).trim().toLowerCase();
    const rawVal = param.slice(eqIndex + 1).trim();
    if (key !== 'charset' || rawVal.length === 0 || seenCharset) {
      return false;
    }
    seenCharset = true;
    if (rawVal.startsWith("'") || rawVal.endsWith("'")) {
      return false;
    }
    const unquoted =
      rawVal.startsWith('"') && rawVal.endsWith('"')
        ? rawVal.slice(1, -1)
        : rawVal;
    if (unquoted.toLowerCase() !== 'utf-8') {
      return false;
    }
  }

  return true;
}

const remediationJsonParser = bodyParser.json({
  strict: true,
  limit: MAX_BODY_BYTES,
  verify: (_req, _res, buf) => {
    const decoded = utf8Decoder.decode(buf);
    if (buf.length > 0 && decoded.trim().length === 0) {
      throw new Error('Whitespace-only JSON body is not allowed');
    }
  },
});

export type RemediationJsonParser = (
  req: Request,
  res: Response,
  next: (err?: unknown) => void,
) => void;

export function createRemediationHttpMiddleware(
  jsonParser: RemediationJsonParser = remediationJsonParser,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Cache-Control', 'no-store');

    if (!hasRequestBody(req)) {
      next();
      return;
    }

    if (
      !isIdentityContentEncoding(req.headers['content-encoding']) ||
      !isValidJsonContentType(req.headers['content-type'])
    ) {
      res.status(415).json({
        statusCode: 415,
        error: 'Unsupported Media Type',
        message: 'Invalid remediation request',
      });
      return;
    }

    jsonParser(req, res, (err?: unknown) => {
      if (!err) {
        if ((req as Request & { body?: unknown }).body === undefined) {
          res.status(400).json({
            statusCode: 400,
            error: 'Bad Request',
            message: 'Invalid remediation request',
          });
          return;
        }
        next();
        return;
      }

      const parserErr = err as {
        status?: number;
        statusCode?: number;
        type?: string;
      };
      if (
        parserErr.status === 413 ||
        parserErr.statusCode === 413 ||
        parserErr.type === 'entity.too.large'
      ) {
        res.status(413).json({
          statusCode: 413,
          error: 'Payload Too Large',
          message: 'Invalid remediation request',
        });
        return;
      }

      res.status(400).json({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Invalid remediation request',
      });
    });
  };
}
