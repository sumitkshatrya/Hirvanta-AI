import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { logger } from '../utils/logger';

export const errorHandler = (
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  logger.error(`Unhandled error at ${req.method} ${req.originalUrl}:`, err);

  const issues = Array.isArray(err?.issues) ? err.issues : Array.isArray(err?.errors) ? err.errors : null;
  if (err instanceof ZodError || err?.name === 'ZodError' || (issues && typeof err?.format === 'function')) {
    res.status(400).json({
      success: false,
      message: 'Validation error',
      errors: (issues || []).map((e: any) => ({
        path: Array.isArray(e.path) ? e.path.join('.') : '',
        message: e.message,
      })),
    });
    return;
  }

  if (
    err?.name === 'MulterError' ||
    err?.message === 'Only PDF and DOCX files are allowed' ||
    err?.name === 'CastError' ||
    err?.name === 'ValidationError'
  ) {
    res.status(400).json({
      success: false,
      message: err.name === 'CastError' ? 'Invalid resource identifier' : err.message,
    });
    return;
  }

  if (err?.code === 11000) {
    res.status(409).json({
      success: false,
      message: 'A conflicting record already exists.',
    });
    return;
  }

  const isUpstreamAxios = Boolean(err?.isAxiosError);
  const statusCode = isUpstreamAxios ? 502 : err.statusCode || err.status || 500;
  const message = isUpstreamAxios
    ? 'Upstream service request failed'
    : err.message || 'Internal server error';

  res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack }),
  });
};
