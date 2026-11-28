export const USER_DOMAIN = 'ubtcchain.tech';
export const ADMIN_DOMAIN = 'ubtcchainadmin.tech';

/**
 * Determines whether the app was opened in Admin Portal mode:
 * - Dedicated Admin Domain (`ubtcchainadmin.tech`, `admin.*`)
 * - Build flag `VITE_ADMIN_PORTAL=true`
 * - Explicit query `?portal=admin` or hash `#admin`
 * Standard `https://ubtcchain.tech` traffic strictly returns `false`,
 * keeping zero Admin UI/buttons visible on the normal user site.
 * All admin APIs and UI actions remain protected by Google Auth + server email verification.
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

  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('portal') === 'admin') {
      return true;
    }
    if ((window.location.hash || '').toLowerCase() === '#admin') {
      return true;
    }
  } catch {
    // ignore
  }

  return false;
}
