#!/usr/bin/env node
/**
 * 云上六职 · local static preview server
 *
 * Usage:
 *   node gongj/serve.mjs            → http://127.0.0.1:4173
 *   node gongj/serve.mjs 8080       → custom port
 *   node gongj/serve.mjs --open     → open the default browser after listen
 *
 * No dependencies. Binds to localhost only. Never writes outside the project.
 */

import http from "node:http";
import fs from "node:fs";
import { createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const HOST = process.env.HOST || "127.0.0.1";
const args = process.argv.slice(2);
const openAfterStart = args.includes("--open");
const portArg = args.find((arg) => /^\d+$/.test(arg));
const PORT = Number(portArg || process.env.PORT || 4173);
const MAX_PORT_TRIES = 20;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function respond(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Campus-Tour": "yunshang-liuzhi",
    ...headers,
  });
  res.end(body);
}

function handleRequest(req, res) {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      respond(res, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
      return;
    }

    const url = new URL(req.url || "/", `http://${req.headers.host || HOST}`);
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch (_) {
      respond(res, 400, "Bad Request");
      return;
    }

    if (pathname === "/" || pathname === "") pathname = "/index.html";
    if (pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }

    let filePath = path.resolve(ROOT, "." + pathname);
    const relative = path.relative(ROOT, filePath);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      respond(res, 403, "Forbidden");
      return;
    }

    let stat;
    try {
      stat = fs.statSync(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, "index.html");
        stat = fs.statSync(filePath);
      }
    } catch (_) {
      respond(res, 404, "404 · Not Found\n\n回到首页：/\n", { "Cache-Control": "no-store" });
      return;
    }
    if (!stat.isFile()) {
      respond(res, 404, "404 · Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const isLongLivedAsset =
      /[\\/]assets[\\/](panos|fonts)[\\/]/.test(filePath) || /[\\/]vendor[\\/]/.test(filePath);
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Accept-Ranges": "bytes",
      "Cache-Control": isLongLivedAsset ? "public, max-age=3600" : "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Campus-Tour": "yunshang-liuzhi",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    };
    res.writeHead(200, headers);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    const stream = createReadStream(filePath);
    stream.on("error", () => {
      if (!res.headersSent) respond(res, 500, "Internal Server Error");
      else res.destroy();
    });
    stream.pipe(res);
  } catch (error) {
    console.error("[serve] request error:", error);
    if (!res.headersSent) respond(res, 500, "Internal Server Error");
    else res.destroy();
  }
}

function openInBrowser(url) {
  let command;
  let args;
  if (process.platform === "win32") {
    command = "cmd.exe";
    args = ["/d", "/c", "start", "", url];
  } else if (process.platform === "darwin") {
    command = "open";
    args = [url];
  } else {
    command = "xdg-open";
    args = [url];
  }
  try {
    const child = spawn(command, args, {
      stdio: "ignore",
      detached: true,
      windowsHide: true,
    });
    child.on("error", () => {
      console.log(`  请手动在浏览器中打开：${url}`);
    });
    child.unref();
  } catch (_) {
    console.log(`  请手动在浏览器中打开：${url}`);
  }
}

function isTourAt(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: HOST, port, path: "/", timeout: 900 }, (res) => {
      if (res.headers["x-campus-tour"] === "yunshang-liuzhi") {
        res.resume();
        resolve(true);
        return;
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
        if (body.length > 160000) {
          res.destroy();
          resolve(body.includes("云上六职"));
        }
      });
      res.on("end", () => resolve(body.includes("云上六职")));
      res.on("error", () => resolve(false));
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

let activeServer = null;

function startOn(port, attempt = 0) {
  const url = `http://${HOST}:${port}/`;
  const srv = http.createServer(handleRequest);
  activeServer = srv;

  srv.on("error", async (error) => {
    if (error.code === "EADDRINUSE") {
      if (await isTourAt(port)) {
        console.log("");
        console.log(`  检测到「云上六职」已在运行：${url}`);
        console.log("  无需重复启动，直接用浏览器打开即可。");
        console.log("");
        if (openAfterStart) openInBrowser(url);
        process.exit(0);
      }
      if (attempt < MAX_PORT_TRIES) {
        console.log(`  端口 ${port} 被其他程序占用，自动尝试 ${port + 1} …`);
        startOn(port + 1, attempt + 1);
        return;
      }
    }
    if (error.code === "EADDRINUSE") {
      console.error(`\n端口 ${PORT}–${port} 均被占用。请指定一个空闲端口，例如：node gongj/serve.mjs ${port + 1}\n`);
    } else {
      console.error("[serve] server error:", error);
    }
    process.exitCode = 1;
  });

  srv.listen(port, HOST, () => {
    console.log("");
    console.log("  云上六职 · 六安职业技术学院全景漫游");
    console.log("  ─────────────────────────────────────────");
    console.log(`  本地地址  ${url}`);
    console.log("  如果浏览器没有自动打开，请复制上面的地址手动访问");
    console.log("  按键      Ctrl + C 停止服务");
    console.log("");
    if (openAfterStart) openInBrowser(url);
  });
}

startOn(PORT);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (activeServer) activeServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 800).unref();
  });
}
