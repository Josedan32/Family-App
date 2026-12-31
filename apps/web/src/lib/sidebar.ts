/** A cookie, so the server draws the sidebar as it was left and nothing jumps. */
export const SIDEBAR_COOKIE = "fh-sidebar";
export const SIDEBAR_COLLAPSED = "collapsed";

export function rememberSidebar(collapsed: boolean): void {
  const value = collapsed ? SIDEBAR_COLLAPSED : "open";
  document.cookie = `${SIDEBAR_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
}
