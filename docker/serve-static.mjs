import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const root = path.resolve(process.env.STATIC_ROOT ?? "/app/apps/web/out");
const port = Number(process.env.PORT ?? 3000);

const contentTypes = {
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
};

async function resolveFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const clean = path.posix.normalize(decoded).replace(/^\/+/, "");
  const base = clean.replace(/\/+$/, "");
  const candidates = clean === "" ? ["index.html"] : [clean, `${base}.html`, `${base}/index.html`];

  for (const relative of candidates) {
    const absolute = path.resolve(root, relative);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) continue;
    try {
      if ((await stat(absolute)).isFile()) return absolute;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

async function send(res, file, status, method) {
  const { size } = await stat(file);
  res.writeHead(status, {
    "Content-Type": contentTypes[path.extname(file)] ?? "application/octet-stream",
    "Content-Length": size,
  });
  if (method === "HEAD") {
    res.end();
    return;
  }
  await new Promise((resolve, reject) => {
    const stream = createReadStream(file);
    stream.on("error", reject);
    stream.on("end", resolve);
    stream.pipe(res);
  });
}

createServer(async (req, res) => {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }

    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    const file = await resolveFile(pathname);
    if (file) {
      await send(res, file, 200, req.method);
      return;
    }

    const notFound = (await resolveFile("/404.html")) ?? (await resolveFile("/_not-found.html"));
    if (notFound) {
      await send(res, notFound, 404, req.method);
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
  } catch {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end("Internal Server Error");
  }
}).listen(port, "0.0.0.0", () => {
  console.log(`Serving ${root} on http://0.0.0.0:${port}`);
});
