import { NextFunction, Request, Response } from 'express';
import { JsonWebTokenError } from 'jsonwebtoken';
import { AUTH_COOKIE_NAME, verifyAuthToken } from './jwt';
import { findUserById, toPublicUser, PublicUser } from './userRepository';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

export function attachUser(req: Request, _res: Response, next: NextFunction): void {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (!token) return next();
  let payload;
  try {
    payload = verifyAuthToken(token);
  } catch (err) {
    if (err instanceof JsonWebTokenError) return next();
    return next(err);
  }
  const user = findUserById(payload.userId);
  if (user && (payload.tokenVersion ?? 0) === user.token_version) {
    req.user = toPublicUser(user);
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges required' });
    return;
  }
  next();
}
