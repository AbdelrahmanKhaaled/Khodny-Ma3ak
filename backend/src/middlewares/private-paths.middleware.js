/**
 * The backend serves NO static files. As defense in depth, anything that looks like private storage,
 * confidential references, VCS or env files is answered with a plain 404 before routing.
 */
const BLOCKED = /(^|\/)(storage|private|references|\.git|\.env[^/]*|node_modules)(\/|$)/i;

export function blockPrivatePaths(req, res, next) {
  let path = req.path;
  try { path = decodeURIComponent(path); } catch { /* keep raw path */ }
  if (BLOCKED.test(path) || path.includes('..')) {
    return res.status(404).json({ success: false, message: 'Route not found', error: { code: 'ROUTE_NOT_FOUND' }, requestId: req.id });
  }
  return next();
}