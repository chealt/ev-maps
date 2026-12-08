// Request bodies, refused before a route reads them. Each route checks its own
// limit only after it has the body (`const body = await request.text(); if
// (body.length > MAX_BODY_BYTES) …`), but Cloudflare accepts request bodies up
// to 100 MB and a Worker isolate has 128 MB of memory: a body larger than any
// route would read is buffered in the isolate first, and some of the routes
// need no account (`POST /api/errors`, `/api/auth/*`).

// Above every route's own limit (charger suggestions: 12 MB, in characters),
// with room for the UTF-8 bytes of the little non-ASCII text a body carries
// (its photos are base64), and well under the isolate's memory.
const MAX_REQUEST_BYTES = 20 * 1024 * 1024;

// Whether the request's body is larger than `maxBytes`. A declared length
// (every client of the API sends one) answers it without reading the body; a
// body without one (chunked) is read on a copy, up to the limit, so the route
// still reads the original.
const isBodyTooLarge = async (request, maxBytes = MAX_REQUEST_BYTES) => {
  if (!request.body) {
    return false;
  }
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const size = Number(declared);
    return !Number.isInteger(size) || size < 0 || size > maxBytes;
  }
  let reader;
  try {
    reader = request.clone().body.getReader();
  } catch {
    // A body that can't be copied can't be read in full either.
    return true;
  }
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return false;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return true;
    }
  }
};

export { MAX_REQUEST_BYTES, isBodyTooLarge };
