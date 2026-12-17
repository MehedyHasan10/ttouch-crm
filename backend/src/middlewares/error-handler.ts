import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';
import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { AppError } from '../utils/http-error';

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ message: `Endpoint not found: ${req.method} ${req.path}`, code: 'NOT_FOUND' });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) {
    console.error('[error after headers sent]', err);
    res.end();
    return;
  }
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    res.status(422).json({ message: details[0]?.message ?? 'Validation failed', code: 'VALIDATION_ERROR', details });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json({ message: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) });
    return;
  }
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? `File is too large. Maximum size is ${env.IMPORT_MAX_FILE_MB} MB.` : err.message;
    res.status(400).json({ message, code: 'UPLOAD_ERROR' });
    return;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const known: Record<string, [number, string, string]> = {
      P2002: [409, 'A record with the same unique value already exists', 'DUPLICATE'],
      P2025: [404, 'Record not found', 'NOT_FOUND'],
      P2003: [409, 'This record is linked to other records and cannot be changed this way', 'LINKED_RECORDS'],
    };
    const match = known[err.code];
    if (match) {
      res.status(match[0]).json({ message: match[1], code: match[2] });
      return;
    }
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ message: 'Malformed JSON request body', code: 'BAD_JSON' });
    return;
  }
  if ((err as { status?: number }).status === 413) {
    res.status(413).json({ message: 'Request body too large', code: 'TOO_LARGE' });
    return;
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ message: 'Something went wrong on the server. Please try again.', code: 'INTERNAL_ERROR' });
}
