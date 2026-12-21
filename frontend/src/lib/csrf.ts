function parseOrigin(value: string): URL | null {
  const candidate = value.trim();
  if (!candidate || candidate === "null") return null;

  try {
    const url = new URL(candidate);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export function isTrustedOrigin(
  originHeader: string | null,
  requestHostHeader?: string | null,
): boolean {
  if (!originHeader) return false;
  const requestOrigin = parseOrigin(originHeader);
  if (!requestOrigin) return false;

  const isDevelopment = process.env.NODE_ENV === "development";
  const allowedOrigins = new Set<string>();

  if (isDevelopment) {
    allowedOrigins.add("http://localhost:3000");
    allowedOrigins.add("http://127.0.0.1:3000");
    allowedOrigins.add("http://[::1]:3000");
  }

  for (const configured of (process.env.CSRF_ALLOWED_ORIGINS ?? "").split(",")) {
    const parsed = parseOrigin(configured);
    if (!parsed) continue;
    const loopback = isLoopbackHost(parsed.hostname);
    if ((!loopback && parsed.protocol === "https:") || (isDevelopment && loopback)) {
      allowedOrigins.add(parsed.origin);
    }
  }

  if (process.env.VERCEL === "1" && process.env.VERCEL_URL) {
    const deploymentOrigin = parseOrigin(`https://${process.env.VERCEL_URL}`);
    if (deploymentOrigin?.hostname.endsWith(".vercel.app")) {
      allowedOrigins.add(deploymentOrigin.origin);
    }
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    const prodOrigin = parseOrigin(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
    if (prodOrigin) {
      allowedOrigins.add(prodOrigin.origin);
    }
  }

  if (requestHostHeader) {
    const cleanHost = requestHostHeader.split(",")[0]?.trim();
    if (cleanHost && requestOrigin.host === cleanHost) {
      const loopback = isLoopbackHost(requestOrigin.hostname);
      if (requestOrigin.protocol === "https:" || loopback) {
        return true;
      }
    }
  }

  return allowedOrigins.has(requestOrigin.origin);
}
