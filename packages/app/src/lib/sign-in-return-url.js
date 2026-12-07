// The page to come back to after signing in: its path and query, without a
// previous sign-in error, or with the marker when a sign-in failed
// (src/components/user-menu/UserMenu.js).
const SIGN_IN_ERROR_PARAM = "sign-in-error";

const returnUrl = ({ failed, href = window.location.href }) => {
  const url = new URL(href);
  url.searchParams.delete(SIGN_IN_ERROR_PARAM);
  if (failed) {
    url.searchParams.set(SIGN_IN_ERROR_PARAM, "");
  }
  return `${url.pathname}${url.search}`;
};

export { SIGN_IN_ERROR_PARAM, returnUrl };
