import { currentUser, sameOrigin } from './auth';
import { hasRole, ROLES } from './rbac';

// Wrap every shopkeeper API: must be logged in & active, authorized by role, same-origin for writes, errors never leak details.
export const admin = (handler, opts = {}) => async (req, ctx) => {
  const user = currentUser();
  if (!user) return Response.json({ error: 'Please sign in' }, { status: 401 });
  const allowed = Array.isArray(opts.roles) ? opts.roles : ROLES;
  if (!hasRole(user, allowed)) return Response.json({ error: 'Owner permission required' }, { status: 403 });
  if (req.method !== 'GET' && !sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  try { return await handler(req, user, ctx); }
  catch (e) { console.error(e); return Response.json({ error: 'Server error' }, { status: 500 }); }
};

export const ownerOnly = (handler) => admin(handler, { roles: ['owner'] });
