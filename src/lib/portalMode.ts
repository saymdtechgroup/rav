export const USER_DOMAIN = 'ubtcchain.tech';
export const ADMIN_DOMAIN = 'ubtcchainadmin.tech';

/**
 * Determines whether the app was opened on the dedicated Admin Domain
 * (`ubtcchainadmin.tech`, `www.ubtcchainadmin.tech`, or `admin.*`),
 * or via build flag `VITE_ADMIN_PORTAL=true`, or preview query `?portal=admin`.
 * On `ubtcchain.tech` and all standard user URLs this strictly returns `false`,
 * ensuring zero Admin UI or options appear on the User Dashboard.
 */
export function isAdminPortalHost(): boolean {
  if (import.meta.env?.VITE_ADMIN_PORTAL === 'true') {
    return true;
  }
  if (typeof window === 'undefined') {
    return false;
  }

  const host = (window.location.hostname || '').toLowerCase().trim();
  if (
    host === ADMIN_DOMAIN ||
    host === `www.${ADMIN_DOMAIN}` ||
    host.startsWith('admin.')
  ) {
    return true;
  }

  // Strictly forbid admin portal on main public user domain
  if (host === USER_DOMAIN || host === `www.${USER_DOMAIN}`) {
    return false;
  }

  // Allow isolated Admin testing in preview/local dev only via explicit ?portal=admin
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('portal') === 'admin') {
      return true;
    }
  } catch {
    // ignore
  }

  return false;
}
