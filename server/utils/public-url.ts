import type { StrapiConfig } from '../types';
import type { PluginConfig } from '../../shared/config';

function absoluteHttpUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return;
  return new URL(value);
}

export function getPublicPath(strapi: StrapiConfig): string {
  const url = strapi.config.get('server.url');
  if (typeof url !== 'string' || !url) return '';
  const path = new URL(url, 'http://localhost').pathname.replace(/^\/+|\/+$/g, '');
  return path ? `/${path}` : '';
}

export function getPublicLocation(strapi: StrapiConfig, config: PluginConfig) {
  const override =
    absoluteHttpUrl(config.OIDC_PUBLIC_URL) || absoluteHttpUrl(process.env.PUBLIC_URL);
  const url = override || absoluteHttpUrl(strapi.config.get('server.url'));
  return {
    origin: url?.origin ?? '',
    hasOriginOverride: !!override,
    // Older setups could supply a path in PUBLIC_URL or OIDC_PUBLIC_URL.
    path: getPublicPath(strapi) || (url?.pathname ?? '').replace(/\/+$/, ''),
  };
}
