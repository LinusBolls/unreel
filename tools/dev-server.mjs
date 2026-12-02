// Relay between a command line and DevBridge.swift in a simulator build. Listens on this machine only.
//   curl -s localhost:8765/eval --data-binary 'return location.href'     runs code in the page
//   curl -s localhost:8765/script --data-binary @web/unreel.js           swaps the blocker and reloads
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const COMMAND_TIMEOUT_MS = 60_000;
const POLL_TIMEOUT_MS = 50_000;
const queue = [];
const waitingApps = [];
const pending = new Map();

const readBody = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString()));
  });

const send = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(body);
};

function dispatch() {
  while (queue.length > 0 && waitingApps.length > 0) {
    send(waitingApps.shift(), 200, JSON.stringify(queue.shift()));
  }
}

createServer(async (request, response) => {
  if (request.url === "/next") {
    waitingApps.push(response);
    const timer = setTimeout(() => {
      const index = waitingApps.indexOf(response);
      if (index >= 0) {
        waitingApps.splice(index, 1);
        send(response, 204, "");
      }
    }, POLL_TIMEOUT_MS);
    response.on("close", () => {
      clearTimeout(timer);
      const index = waitingApps.indexOf(response);
      if (index >= 0) waitingApps.splice(index, 1);
    });
    return dispatch();
  }
  if (request.url === "/result") {
    const { id, value } = JSON.parse(await readBody(request));
    pending.get(id)?.(value);
    pending.delete(id);
    return send(response, 200, "{}");
  }
  if (request.url === "/eval" || request.url === "/script") {
    const id = randomUUID();
    const code = await readBody(request);
    const timer = setTimeout(() => {
      pending.delete(id);
      send(response, 504, '"timed out waiting for the app"\n');
    }, COMMAND_TIMEOUT_MS);
    pending.set(id, (value) => {
      clearTimeout(timer);
      send(response, 200, `${JSON.stringify(value, null, 1)}\n`);
    });
    queue.push({ id, code, type: request.url.slice(1) });
    return dispatch();
  }
  send(response, 404, "{}");
}).listen(8765, "127.0.0.1");
