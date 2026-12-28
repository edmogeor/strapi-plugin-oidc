import { describe, it, expect } from 'vitest';
import { getOidcSignInUrl, shouldRedirectToOidc } from '../../../admin/src/utils/shouldRedirect';

it('starts SSO on the public backend and preserves the Admin destination', () => {
  const url = new URL(
    getOidcSignInUrl(
      { pathname: '/strapi-one/admin/content-manager', search: '?tab=list', hash: '#items' },
      true,
      'https://example.test/strapi-one',
    ),
  );
  expect(url.pathname).toBe('/strapi-one/strapi-plugin-oidc/oidc');
  expect(url.searchParams.get('redirectTo')).toBe(
    '/strapi-one/admin/content-manager?tab=list#items',
  );
  expect(url.searchParams.get('oidc_redirect')).toBe('1');
});

describe('shouldRedirectToOidc', () => {
  it('returns true when unauthenticated with no bounce', () => {
    expect(
      shouldRedirectToOidc({
        pathname: '/admin',
        search: '',
        localStorage: { getItem: () => null },
        cookies: '',
      }),
    ).toBe(true);
  });

  it('returns false when server bounce query param is present', () => {
    expect(
      shouldRedirectToOidc({
        pathname: '/admin/auth/login',
        search: '?oidc_redirect=1',
        localStorage: { getItem: () => null },
        cookies: '',
      }),
    ).toBe(false);
  });

  it('returns false when token exists in localStorage', () => {
    expect(
      shouldRedirectToOidc({
        pathname: '/admin',
        search: '',
        localStorage: { getItem: (_key: string) => 'mock-token' },
        cookies: '',
      }),
    ).toBe(false);
  });

  it('returns false when token exists in cookie', () => {
    expect(
      shouldRedirectToOidc({
        pathname: '/admin',
        search: '',
        localStorage: { getItem: () => null },
        cookies: 'jwtToken=mock-cookie-token; other=value',
      }),
    ).toBe(false);
  });

  it('uses the configured access cookie name', () => {
    const params = {
      pathname: '/strapi-one/admin',
      search: '',
      localStorage: { getItem: () => null },
      cookieName: 'strapi_one_token',
    };
    expect(shouldRedirectToOidc({ ...params, cookies: 'jwtToken=another-instance' })).toBe(true);
    expect(shouldRedirectToOidc({ ...params, cookies: 'strapi_one_token=this-instance' })).toBe(
      false,
    );
  });

  it('returns true when search has unrelated query params', () => {
    expect(
      shouldRedirectToOidc({
        pathname: '/admin',
        search: '?other=value',
        localStorage: { getItem: () => null },
        cookies: '',
      }),
    ).toBe(true);
  });

  it('returns false when bounce param appears among multiple query params', () => {
    expect(
      shouldRedirectToOidc({
        pathname: '/admin/auth/login',
        search: '?redirectTo=%2Fadmin&oidc_redirect=1',
        localStorage: { getItem: () => null },
        cookies: '',
      }),
    ).toBe(false);
  });
});
