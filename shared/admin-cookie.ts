import { JWT_TOKEN_KEY } from './constants';

export function resolveAdminAccessCookie(rawName: unknown, rawPath: unknown, rawDomain: unknown) {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  const path = typeof rawPath === 'string' ? rawPath.trim() : '';
  const domain = typeof rawDomain === 'string' ? rawDomain.trim() : '';
  return {
    name: /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name) ? name : JWT_TOKEN_KEY,
    path: path.startsWith('/') && !/[\u0000-\u001f\u007f;]/.test(path) ? path : '',
    domain: domain && !/[\u0000-\u001f\u007f;,\s/:]/.test(domain) ? domain : '',
  };
}
