import * as client from 'openid-client';
import { getOidcConfig } from '../../utils/oidc-client';
import { clearAuthCookies, COOKIE_NAMES, readCookie, oidcCookieName } from '../../utils/cookies';
import { getAuditLogService, getWhitelistService } from '../../utils/services';
import { getClientIp } from '../../utils/ip';
import { resolveSkipLoginPage } from '../../utils/configFlag';
import { getPluginConfig } from '../../utils/pluginConfig';
import { OIDC_SIGN_IN_PATH } from '../../../shared/constants';
import type { StrapiContext } from '../../types';
import { getPublicLocation, getPublicPath } from '../../utils/public-url';
import { resolveAdminRedirect } from '../../utils/redirect';

export async function logout(ctx: StrapiContext) {
  let oidcConfig;
  try {
    oidcConfig = await getOidcConfig();
  } catch (err) {
    strapi.log.error('[strapi-plugin-oidc] Failed to fetch OIDC config for logout:', err);
    oidcConfig = null;
  }

  const idToken = readCookie(ctx, oidcCookieName(strapi, COOKIE_NAMES.idToken));
  const userEmail = readCookie(ctx, oidcCookieName(strapi, COOKIE_NAMES.userEmail));

  const adminUrl = resolveAdminRedirect(strapi);
  const adminPath = new URL(adminUrl, 'http://localhost').pathname.replace(/\/+$/, '');
  const { origin, path, hasOriginOverride } = getPublicLocation(strapi, getPluginConfig(strapi));
  const whitelistService = getWhitelistService();
  const settings = await whitelistService.getSettings();
  const skipLogin = resolveSkipLoginPage(strapi, settings?.skipLoginPage);
  const legacyPath = getPublicPath(strapi) ? '' : path;
  const fallbackPath = skipLogin
    ? `${path}${OIDC_SIGN_IN_PATH}`
    : `${legacyPath}${adminPath}/auth/login`;
  const fallbackUrl = hasOriginOverride || path ? `${origin}${fallbackPath}` : fallbackPath;

  clearAuthCookies(strapi, ctx);

  if (!idToken) {
    return ctx.redirect(fallbackUrl);
  }

  const auditLog = getAuditLogService();
  if (userEmail) {
    await auditLog
      .log({ action: 'logout', email: userEmail, ip: getClientIp(strapi, ctx) })
      .catch((err) => {
        strapi.log.error('[strapi-plugin-oidc] Audit log failed on logout:', err);
      });
  }

  if (oidcConfig) {
    try {
      const endSessionUrl = client.buildEndSessionUrl(oidcConfig, {
        id_token_hint: idToken,
        post_logout_redirect_uri: origin ? `${origin}${fallbackPath}` : fallbackUrl,
      });
      return ctx.redirect(endSessionUrl.href);
    } catch (err) {
      strapi.log.error('[strapi-plugin-oidc] Failed to build end session URL:', err);
    }
  }

  return ctx.redirect(fallbackUrl);
}
