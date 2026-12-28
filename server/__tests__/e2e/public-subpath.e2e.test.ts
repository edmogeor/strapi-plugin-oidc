import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { MOCK_OIDC_CONFIG, setSettings, storeNonceFromResponse } from './test-helpers';
import { oidcServer } from './setup';
import { OIDC_CALLBACK_PATH, OIDC_SIGN_IN_PATH } from '../../../shared/constants';

const origin = 'https://example.test';
const prefix = '/strapi-one';
const expectedCallback = `${origin}${prefix}${OIDC_CALLBACK_PATH}`;

vi.stubEnv('PUBLIC_URL', prefix);

beforeAll(async () => {
  const strapi = globalThis.strapiInstance;
  strapi.config.set('plugin::strapi-plugin-oidc', { ...MOCK_OIDC_CONFIG, OIDC_PUBLIC_URL: origin });
  strapi.config.set('admin.auth.cookie.name', 'strapi_one_token');
  strapi.config.set('admin.auth.cookie.path', `${prefix}/admin`);
  await setSettings(strapi, false, false, true);
});

it('does not reuse login cookie names at another public subpath', async () => {
  const strapi = globalThis.strapiInstance;
  const server = request(strapi.server.httpServer);
  const first = await server.get(OIDC_SIGN_IN_PATH).expect(302);
  strapi.config.set('server.url', '/strapi-two');
  strapi.config.set('plugin::strapi-plugin-oidc', {
    ...MOCK_OIDC_CONFIG,
    OIDC_PUBLIC_URL: origin,
    OIDC_FORCE_SECURE_COOKIES: true,
  });
  try {
    const second = await server.get(OIDC_SIGN_IN_PATH).expect(302);
    const target = new URL(second.headers.location).searchParams.get('redirect_uri');
    expect(target).toBe(`${origin}/strapi-two${OIDC_CALLBACK_PATH}`);
    const firstNames = (first.get('Set-Cookie') ?? []).map((cookie) => cookie.split('=')[0]);
    const secondCookies = second.get('Set-Cookie') ?? [];
    expect(secondCookies.every((cookie) => /^__Host-.*; path=\/;.*secure/i.test(cookie))).toBe(
      true,
    );
    const secondNames = secondCookies.map((cookie) => cookie.slice('__Host-'.length).split('=')[0]);
    expect(secondNames).toHaveLength(firstNames.length);
    expect(secondNames.filter((name) => firstNames.includes(name))).toEqual([]);
  } finally {
    strapi.config.set('server.url', prefix);
    strapi.config.set('plugin::strapi-plugin-oidc', {
      ...MOCK_OIDC_CONFIG,
      OIDC_PUBLIC_URL: origin,
    });
  }
});

afterAll(() => {
  vi.unstubAllEnvs();
});

it('uses public OIDC URLs while handling prefix-stripped requests in Strapi', async () => {
  const strapi = globalThis.strapiInstance;
  const server = request(strapi.server.httpServer);
  const admin = await server.get('/admin/content-manager?tab=list').expect(302);
  const redirect = new URL(admin.headers.location, origin);
  expect(redirect.pathname).toBe(`${prefix}${OIDC_SIGN_IN_PATH}`);
  expect(redirect.searchParams.get('redirectTo')).toBe(`${prefix}/admin/content-manager?tab=list`);

  const login = await server.get(`${OIDC_SIGN_IN_PATH}${redirect.search}`).expect(302);
  const authorization = new URL(login.headers.location);
  expect(authorization.searchParams.get('redirect_uri')).toBe(expectedCallback);
  const loginCookies = login.get('Set-Cookie') ?? [];
  expect(loginCookies.filter((cookie) => !cookie.split('=')[0].endsWith('.sig'))).toHaveLength(4);
  expect(loginCookies).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^oidc_state_[\w-]+=.+; path=\/;.*httponly/i),
      expect.stringMatching(/^oidc_code_verifier_[\w-]+=.+; path=\/;.*httponly/i),
    ]),
  );

  const tokenRequest = vi.fn();
  const captureRedirect = ({ request: outgoing }: { request: Request }) => {
    if (outgoing.url === 'https://mock-oidc.com/token') {
      tokenRequest(outgoing.clone().formData());
    }
  };
  oidcServer.events.on('request:start', captureRedirect);
  try {
    storeNonceFromResponse(login);
    const state = authorization.searchParams.get('state');
    const cookies = loginCookies.map((cookie) => cookie.split(';')[0]).join('; ');
    const callback = await server
      .get(`${OIDC_CALLBACK_PATH}?code=mock-code&state=${state}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(tokenRequest).toHaveBeenCalledOnce();
    const tokenBody = await tokenRequest.mock.calls[0][0];
    expect(tokenBody.get('redirect_uri')).toBe(expectedCallback);
    expect(callback.text).toContain(`location.href = "${prefix}/admin/content-manager?tab=list"`);
    expect(callback.text).toMatch(/strapi_one_token=.+; Path=\/strapi-one\/admin/);

    const sessionCookies = callback.get('Set-Cookie') ?? [];
    expect(sessionCookies).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^strapi_admin_refresh=.+; path=\/strapi-one\/admin/i),
        expect.stringMatching(/^oidc_id_token_[\w-]+=.+; path=\/;/i),
      ]),
    );
    const idTokenCookies = sessionCookies
      .filter((cookie) => cookie.startsWith('oidc_id_token_'))
      .map((cookie) => cookie.split(';')[0]);
    const logout = await server
      .get('/strapi-plugin-oidc/logout')
      .set('Cookie', idTokenCookies.join('; '))
      .expect(302);
    const logoutUrl = new URL(logout.headers.location);
    expect(logoutUrl.origin).toBe('https://mock-oidc.com');
    expect(logoutUrl.searchParams.get('post_logout_redirect_uri')).toBe(
      `${origin}${prefix}${OIDC_SIGN_IN_PATH}`,
    );
  } finally {
    oidcServer.events.removeListener('request:start', captureRedirect);
  }
});
