import { getPluginConfig } from '../../utils/pluginConfig';
import { OIDC_CALLBACK_PATH } from '../../../shared/constants';
import type { PluginConfig } from '../../../shared/config';
import type { StrapiConfig } from '../../types';
import { getPublicLocation } from '../../utils/public-url';

export function resolveRedirectUri(strapi: StrapiConfig, config: PluginConfig): string {
  const { origin, path } = getPublicLocation(strapi, config);
  const publicOrigin =
    origin || (process.env.NODE_ENV !== 'production' ? 'http://localhost:1337' : '');

  if (!publicOrigin) {
    throw new Error(
      'OIDC_PUBLIC_URL or PUBLIC_URL must be set in production. Provide your Strapi origin (e.g. https://myapp.com).',
    );
  }

  return `${publicOrigin}${path}${OIDC_CALLBACK_PATH}`;
}

export function configValidation(): PluginConfig {
  const config = getPluginConfig(strapi);

  if (!config.OIDC_ISSUER || !config.OIDC_CLIENT_ID) {
    const missing = [];
    if (!config.OIDC_ISSUER) missing.push('OIDC_ISSUER');
    if (!config.OIDC_CLIENT_ID) missing.push('OIDC_CLIENT_ID');
    throw new Error(
      `Missing required config keys: ${missing.join(', ')}. Set them via plugin config or environment variables.`,
    );
  }

  return config;
}
