import request, { Agent } from 'supertest';
import type { Core, AuditLogService } from './test-types';
import { http, HttpResponse } from 'msw';
import { oidcServer } from './setup';
import { expect, beforeAll, beforeEach } from 'vitest';
import type { Readable } from 'node:stream';
import type { PluginConfig } from '../../../shared/config';
export { clearRateLimitMap, getRateLimitMapSize } from '../../routes';

export function getPluginController<T>(
  strapi: Core.Strapi,
  name: string,
  // Strapi's plugin API returns untyped controllers — this is the boundary adapter.
): T {
  return strapi.plugin('strapi-plugin-oidc').controller(name) as T;
}

export function getPluginConfig(strapi: Core.Strapi): PluginConfig {
  const cfg = strapi.config.get('plugin::strapi-plugin-oidc');
  if (cfg !== null && typeof cfg === 'object' && !Array.isArray(cfg)) {
    return cfg as PluginConfig;
  }
  return {} as PluginConfig;
}

export async function streamToString(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks).toString('utf8');
}

export function storeNonceFromResponse(res: { headers: Record<string, unknown> }): void {
  const raw = res.headers['set-cookie'];
  if (!raw) return;

  const headers: unknown[] = Array.isArray(raw) ? raw : [raw];
  for (const h of headers) {
    const match = String(h).match(/^(?:__Host-)?oidc_nonce(?:_[A-Za-z0-9_-]+)?=([^;]+)/);
    if (match) {
      globalThis.__testOidcNonce = match[1];
      return;
    }
  }
}

export const MOCK_OIDC_CONFIG = {
  REMEMBER_ME: false,
  OIDC_ISSUER: 'https://mock-oidc.com',
  OIDC_PUBLIC_URL: '',
  OIDC_CLIENT_ID: 'mock-client-id',
  OIDC_CLIENT_SECRET: 'mock-client-secret',
  OIDC_SCOPE: 'openid profile email',
  OIDC_FAMILY_NAME_FIELD: 'family_name',
  OIDC_GIVEN_NAME_FIELD: 'given_name',
  OIDC_ENFORCE: null,
  OIDC_FORCE_SECURE_COOKIES: false,
  AUDIT_LOG_RETENTION_DAYS: 90,
  OIDC_GROUP_FIELD: 'groups',
  OIDC_GROUP_ROLE_MAP: '{}',
  OIDC_SKIP_LOGIN_PAGE: null,
};

export const setSettings = (
  strapi: Core.Strapi,
  useWhitelist: boolean,
  enforceOIDC: boolean,
  skipLoginPage = true,
): Promise<void> =>
  strapi
    .plugin('strapi-plugin-oidc')
    .service('whitelist')
    .setSettings({ useWhitelist, enforceOIDC, skipLoginPage });

export async function initiateLoginAndCallback(agent: Agent): Promise<{ state: string | null }> {
  const loginRes = await agent.get('/strapi-plugin-oidc/oidc').redirects(0);
  storeNonceFromResponse(loginRes);
  const state = new URL(loginRes.headers.location).searchParams.get('state');
  await agent.get(`/strapi-plugin-oidc/oidc/callback?code=mock-code&state=${state}`).redirects(0);
  return { state };
}

export function getStateFromLoginRes(loginRes: { headers: Record<string, string> }): string | null {
  const location = loginRes.headers.location;
  return location ? new URL(location).searchParams.get('state') : null;
}

export function performCallback(agent: Agent, state: string | null): ReturnType<Agent['get']> {
  return agent.get(`/strapi-plugin-oidc/oidc/callback?code=mock-code&state=${state}`).redirects(0);
}

export async function loginAndExpectSuccess(agent: Agent) {
  const loginRes = await agent.get('/strapi-plugin-oidc/oidc').redirects(0);
  storeNonceFromResponse(loginRes);
  const state = new URL(loginRes.headers.location).searchParams.get('state');
  const callbackRes = await performCallback(agent, state);
  expect(callbackRes.status).toBe(200);
  return callbackRes;
}

export async function expectAuditLogAfterCallback(
  agent: Agent,
  strapi: Core.Strapi,
  action: string,
) {
  const callbackUrl = await initiateLogin(agent);
  await agent.get(callbackUrl).redirects(0);
  const logs = await queryAuditLog(strapi, action);
  expect(logs.length).toBeGreaterThan(0);
  return logs;
}

export function expectUserRoleIdsToContain(
  user: { roles: Array<{ id: number }> },
  expectedRoleIds: string[],
) {
  const userRoleIds = user.roles.map((r: { id: number }) => String(r.id));
  expect(userRoleIds).toEqual(expect.arrayContaining(expectedRoleIds));
}

export async function applyDefaultOidcConfig(strapi: Core.Strapi) {
  strapi.config.set('plugin::strapi-plugin-oidc', MOCK_OIDC_CONFIG);
  await setSettings(strapi, false, false, true);
}

export function createOidcAgent(strapi: Core.Strapi): ReturnType<typeof request.agent> {
  return request.agent(strapi.server.httpServer);
}

export async function getDefaultOidcRoleIds(strapi: Core.Strapi): Promise<string[]> {
  const record = await strapi
    .query('plugin::strapi-plugin-oidc.roles')
    .findOne({ where: { oauth_type: '4' } });
  return (record?.roles ?? []).map(String);
}

export async function queryAuditLog(
  strapi: Core.Strapi,
  action: string,
  uid = 'plugin::strapi-plugin-oidc.audit-log',
) {
  return strapi.db.query(uid).findMany({ where: { action } });
}

export async function assertGenericAuthError(
  agent: ReturnType<typeof request.agent>,
  callbackUrl: string,
) {
  const res = await agent.get(callbackUrl).redirects(0);
  expect(res.status).toBe(200);
  expect(res.text).toContain('Authentication Failed');
  expect(res.text).toContain('Authentication failed. Please try again.');
  expect(res.text).not.toContain('mock-oidc.com');
  return res;
}

export async function initiateLogin(agent: ReturnType<typeof request.agent>): Promise<string> {
  const loginRes = await agent.get('/strapi-plugin-oidc/oidc').redirects(0);
  storeNonceFromResponse(loginRes);
  return `/strapi-plugin-oidc/oidc/callback?code=mock-code&state=${new URL(loginRes.headers.location).searchParams.get('state')}`;
}

export function setGroupRoleMap(strapi: Core.Strapi, groupRoleMap: Record<string, string[]>) {
  const config = { ...MOCK_OIDC_CONFIG };
  config.OIDC_GROUP_ROLE_MAP = JSON.stringify(groupRoleMap);
  strapi.config.set('plugin::strapi-plugin-oidc', config);
}

export async function loginAndFetchUser(
  strapi: Core.Strapi,
  email: string,
  mswHandler: Parameters<typeof oidcServer.use>[0],
  groupRoleMap: Record<string, string[]>,
) {
  oidcServer.use(mswHandler);
  setGroupRoleMap(strapi, groupRoleMap);
  const agent = request.agent(strapi.server.httpServer);
  await initiateLoginAndCallback(agent);
  return fetchUserWithRoles(strapi, email);
}

export function mswUserInfoHandler(
  email: string,
  firstName: string,
  lastName: string,
  groups: string[],
) {
  return http.get('https://mock-oidc.com/userinfo', () =>
    HttpResponse.json({
      sub: 'mock-sub',
      email,
      email_verified: true,
      family_name: lastName,
      given_name: firstName,
      groups,
    }),
  );
}

export async function setupGroupRoleMapping(
  strapi: Core.Strapi,
  groupRoleMap: Record<string, string[]>,
) {
  setGroupRoleMap(strapi, groupRoleMap);
}

export async function fetchUserWithRoles(strapi: Core.Strapi, email: string) {
  return strapi.db.query('admin::user').findOne({
    where: { email },
    populate: ['roles'],
  });
}

export function assertUserHasRole(user: { roles: Array<{ id: number }> }, roleId: number) {
  const userRoleIds = user.roles.map((r: { id: number }) => r.id);
  expect(userRoleIds).toContain(roleId);
}

export async function getFirstAvailableRole(strapi: Core.Strapi) {
  const availableRoles = await strapi.db.query('admin::role').findMany();
  return availableRoles[0];
}

export function createAuditLogExportCtx(strapi: Core.Strapi): {
  query: Record<string, unknown>;
  set: (k: string, v: string) => void;
  body: unknown;
  strapi: Core.Strapi;
  headers: Record<string, string>;
} {
  const headers: Record<string, string> = {};
  return {
    query: {},
    set: (k: string, v: string) => {
      headers[k] = v;
    },
    body: null,
    strapi,
    headers,
  };
}

export function createSilentExportCtx(strapi: Core.Strapi): {
  query: Record<string, unknown>;
  set: () => void;
  body: unknown;
  strapi: Core.Strapi;
} {
  return {
    query: {},
    set: () => {},
    body: null,
    strapi,
  };
}

export async function parseNdjsonBody(body: import('node:stream').Readable) {
  const text = await streamToString(body);
  const lines = text.split('\n').filter(Boolean);
  return {
    lines,
    text,
    parsed: lines.map((l) => JSON.parse(l)),
  };
}

export async function exportAndCountLines(
  strapi: Core.Strapi,
  auditLogController: { export: (ctx: unknown) => Promise<void> },
) {
  const ctx = createSilentExportCtx(strapi);
  await auditLogController.export(ctx);
  const { lines } = await parseNdjsonBody(ctx.body as import('node:stream').Readable);
  return lines.length;
}

export function createAuditLogSuite(uid: string) {
  const ref = {} as { strapi: Core.Strapi; service: AuditLogService };
  beforeAll(() => {
    ref.strapi = globalThis.strapiInstance;
    ref.service = ref.strapi.plugin('strapi-plugin-oidc').service('auditLog') as AuditLogService;
  });
  beforeEach(async () => {
    await ref.strapi.db.query(uid).deleteMany({});
  });
  return ref;
}

export function expectOidcSessionLogout(res: request.Response) {
  expect(res.status).toBe(302);
  expect(res.headers.location).toContain('https://mock-oidc.com/logout');
  expect(res.headers['set-cookie']).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^oidc_id_token=;/),
      expect.stringMatching(/^strapi_admin_refresh=;/),
    ]),
  );
}

export function expectNonOidcLogoutRedirect(res: request.Response, expectedLocation: string) {
  expect(res.status).toBe(302);
  expect(res.headers.location).toBe(expectedLocation);
  expect(res.headers['set-cookie']).toEqual(
    expect.arrayContaining([expect.stringMatching(/^strapi_admin_refresh=;/)]),
  );
}

export function expectNdjsonExportHeaders(headers: Record<string, string>) {
  expect(headers['Content-Type']).toMatch(/application\/x-ndjson/);
  expect(headers['Content-Disposition']).toMatch(/\.ndjson"$/);
  expect(headers['Cache-Control']).toBe('no-store');
}

export function assertNdjsonFormat(text: string) {
  expect(text.trim().startsWith('[')).toBe(false);
  expect(text.trim().endsWith(']')).toBe(false);
  expect(text).not.toMatch(/},\n/);
  for (const line of text.split('\n').filter(Boolean)) {
    expect(() => JSON.parse(line)).not.toThrow();
  }
}
