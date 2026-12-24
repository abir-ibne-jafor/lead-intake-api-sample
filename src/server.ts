import { createServer } from "node:http";
import { createApp } from "./app.ts";

/**
 * Thin HTTP adapter. All behaviour lives in app.ts; this file only
 * translates between Node's req/res and the app's plain-data contract,
 * and enforces a hard body-size cap while streaming.
 */

const PORT = Number(process.env["PORT"] ?? 3000);
const MAX_BODY_BYTES = 16_384;

const app = createApp({ logger: (line) => console.log(line) });

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  let size = 0;
  let tooLarge = false;

  req.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      tooLarge = true;
      return; // keep draining, stop buffering
    }
    chunks.push(chunk);
  });

  req.on("end", () => {
    const response = app.handleRequest({
      method: req.method ?? "GET",
      url: req.url ?? "/",
      body: tooLarge ? "x".repeat(MAX_BODY_BYTES + 1) : Buffer.concat(chunks).toString("utf8"),
      clientKey: req.socket.remoteAddress ?? "unknown",
    });
    res.writeHead(response.status, {
      "content-type": "application/json; charset=utf-8",
      ...response.headers,
    });
    res.end(JSON.stringify(response.body));
  });
});

server.listen(PORT, () => {
  console.log(`lead-intake-api-sample listening on http://localhost:${PORT}`);
});
