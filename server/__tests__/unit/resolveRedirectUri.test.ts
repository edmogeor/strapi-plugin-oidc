import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveRedirectUri } from '../../controllers/oidc/shared';
import type { PluginConfig } from '../../../shared/config';
import { createMockStrapi } from './mock-strapi';

const baseConfig: PluginConfig = {
  OIDC_PUBLIC_URL: '',
  OIDC_CLIENT_ID: 'test-client',
  OIDC_CLIENT_SECRET: '',
  OIDC_ISSUER: 'https://issuer.example.com',
};

describe('resolveRedirectUri', () => {
  let strapi: ReturnType<typeof createMockStrapi>;
  beforeEach(() => {
    strapi = createMockStrapi();
  });

  afterEach(() => {
    delete process.env.PUBLIC_URL;
    process.env.NODE_ENV = 'test';
  });

  it('uses OIDC_PUBLIC_URL from config when provided', () => {
    const uri = resolveRedirectUri(strapi, {
      ...baseConfig,
      OIDC_PUBLIC_URL: 'https://myapp.com',
    });
    expect(uri).toBe('https://myapp.com/strapi-plugin-oidc/oidc/callback');
  });

  it('strips trailing slashes from OIDC_PUBLIC_URL', () => {
    const uri = resolveRedirectUri(strapi, {
      ...baseConfig,
      OIDC_PUBLIC_URL: 'https://myapp.com/',
    });
    expect(uri).toBe('https://myapp.com/strapi-plugin-oidc/oidc/callback');
  });

  it('strips multiple trailing slashes from OIDC_PUBLIC_URL', () => {
    const uri = resolveRedirectUri(strapi, {
      ...baseConfig,
      OIDC_PUBLIC_URL: 'https://myapp.com///',
    });
    expect(uri).toBe('https://myapp.com/strapi-plugin-oidc/oidc/callback');
  });

  it('falls back to PUBLIC_URL env var when OIDC_PUBLIC_URL is empty', () => {
    process.env.PUBLIC_URL = 'https://env-url.example.com';
    const uri = resolveRedirectUri(strapi, baseConfig);
    expect(uri).toBe('https://env-url.example.com/strapi-plugin-oidc/oidc/callback');
  });

  it('falls back to localhost:1337 when neither config nor env are set (non-production)', () => {
    process.env.NODE_ENV = 'development';
    const uri = resolveRedirectUri(strapi, baseConfig);
    expect(uri).toBe('http://localhost:1337/strapi-plugin-oidc/oidc/callback');
  });

  it('throws in production when no URL is configured', () => {
    process.env.NODE_ENV = 'production';
    expect(() => resolveRedirectUri(strapi, baseConfig)).toThrow(
      'OIDC_PUBLIC_URL or PUBLIC_URL must be set in production.',
    );
  });

  it('uses PUBLIC_URL in production when OIDC_PUBLIC_URL is unset', () => {
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_URL = 'https://prod.example.com';
    const uri = resolveRedirectUri(strapi, baseConfig);
    expect(uri).toBe('https://prod.example.com/strapi-plugin-oidc/oidc/callback');
  });

  it('puts the configured Strapi path on the OIDC origin', () => {
    strapi.config.set('server.url', '/strapi-one/');
    expect(
      resolveRedirectUri(strapi, { ...baseConfig, OIDC_PUBLIC_URL: 'https://prod.example.com/' }),
    ).toBe('https://prod.example.com/strapi-one/strapi-plugin-oidc/oidc/callback');
  });

  it('does not duplicate the path from an absolute PUBLIC_URL', () => {
    process.env.PUBLIC_URL = 'https://prod.example.com/strapi-two/';
    strapi.config.set('server.url', process.env.PUBLIC_URL);
    expect(resolveRedirectUri(strapi, baseConfig)).toBe(
      'https://prod.example.com/strapi-two/strapi-plugin-oidc/oidc/callback',
    );
  });

  it('continues accepting an absolute PUBLIC_URL with a path when Strapi has no prefix', () => {
    process.env.PUBLIC_URL = 'https://prod.example.com/legacy/';
    expect(resolveRedirectUri(strapi, baseConfig)).toBe(
      'https://prod.example.com/legacy/strapi-plugin-oidc/oidc/callback',
    );
  });
});
