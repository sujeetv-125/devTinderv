const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ALLOWED_METHODS = "GET,HEAD,POST,PATCH,DELETE,OPTIONS";
const ALLOWED_HEADERS = new Set(["content-type", "authorization"]);

function readAllowedOrigins(value = process.env.FRONTEND_ORIGINS || "") {
  return new Set(
    value.split(",").map((origin) => origin.trim()).filter(Boolean).map((origin) => {
      let parsed;
      try {
        parsed = new URL(origin);
      } catch (_error) {
        throw new Error("FRONTEND_ORIGINS must contain comma-separated absolute origins.");
      }
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== origin) {
        throw new Error("Each FRONTEND_ORIGINS entry must be an exact HTTP(S) origin without a path.");
      }
      return parsed.origin;
    })
  );
}

function createSecurityMiddleware(options = {}) {
  const allowedOrigins = options.allowedOrigins || readAllowedOrigins();

  return function securityOriginPolicy(req, res, next) {
    const origin = req.get("Origin");
    res.vary("Origin");

    if (origin) {
      if (!allowedOrigins.has(origin)) {
        return res.status(403).json({ message: "Origin is not allowed." });
      }
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Methods", ALLOWED_METHODS);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    }

    if (req.method === "OPTIONS") {
      if (!origin) return res.status(400).json({ message: "Origin is required for preflight requests." });
      const requestedMethod = req.get("Access-Control-Request-Method");
      if (!requestedMethod || !ALLOWED_METHODS.split(",").includes(requestedMethod.toUpperCase())) {
        return res.status(403).json({ message: "Requested method is not allowed." });
      }
      const requestedHeaders = (req.get("Access-Control-Request-Headers") || "")
        .split(",").map((header) => header.trim().toLowerCase()).filter(Boolean);
      if (requestedHeaders.some((header) => !ALLOWED_HEADERS.has(header))) {
        return res.status(403).json({ message: "Requested headers are not allowed." });
      }
      return res.status(204).end();
    }

    // Browsers send Origin on cross-origin state-changing requests. Reject unknown
    // origins even if the browser would later block reading the response.
    if (!SAFE_METHODS.has(req.method) && origin && !allowedOrigins.has(origin)) {
      return res.status(403).json({ message: "Origin is not allowed." });
    }

    return next();
  };
}

function createAuthRateLimiter(options = {}) {
  const windowMs = options.windowMs || 15 * 60 * 1000;
  const max = options.max || 10;
  const now = options.now || Date.now;
  const buckets = new Map();

  return function authRateLimiter(req, res, next) {
    const currentTime = now();
    const key = req.ip || req.socket.remoteAddress || "unknown";
    let bucket = buckets.get(key);

    if (!bucket || currentTime >= bucket.resetAt) {
      bucket = { count: 0, resetAt: currentTime + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, max - bucket.count);
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000))));
      return res.status(429).json({ message: "Too many authentication attempts. Try again later." });
    }

    // Bound memory use under high-cardinality source-IP traffic.
    if (buckets.size > 10000) {
      for (const [address, entry] of buckets) {
        if (currentTime >= entry.resetAt) buckets.delete(address);
      }
      while (buckets.size > 10000) {
        buckets.delete(buckets.keys().next().value);
      }
    }

    return next();
  };
}

module.exports = { readAllowedOrigins, createSecurityMiddleware, createAuthRateLimiter };
