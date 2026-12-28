// In development without the Worker (the tests set EV_MAPS_NO_API_PROXY), the
// Worker's API endpoints have no local server. Answer them here, before Astro's
// page router: otherwise every request falls through to the router, which runs
// the dynamic pages' getStaticPaths() looking for a match (logging a warning
// for each) and adds that work to the shared dev server during the tests.
const notFound = (req, res, next) => {
  if (!req.url?.startsWith("/api/")) {
    return next();
  }
  // Drain the body (e.g. a page's keepalive POST /api/usage or telemetry) so
  // the connection can be reused, and answer without rendering a page.
  req.resume();
  res.statusCode = 404;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: "Not found" }));
};

export { notFound };
