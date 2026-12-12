import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { api, API_BASE, ApiError, SITE_URL } from "../lib/api.js";

test("Chrome permissions and content security policy allow the API origin", () => {
  const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url)));
  const origin = new URL(API_BASE).origin;
  assert.equal(SITE_URL, origin);
  assert.ok(manifest.host_permissions.includes(`${origin}/*`));
  const connectSrc = manifest.content_security_policy.extension_pages.split(";")
    .map((directive) => directive.trim().split(/\s+/))
    .find(([name]) => name === "connect-src");
  assert.ok(connectSrc?.includes(origin));
});

test("preserves the request route when a host returns an HTML 404", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("<h1>Not Found</h1>", { status: 404 }));
  await assert.rejects(api.createSession("Essay", 25), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 404);
    assert.equal(error.code, "http_404");
    assert.deepEqual(error.request, { method: "POST", url: API_BASE + "/session" });
    return true;
  });
});

test("preserves the pairing error without exposing the code in request details", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "pairing_code_invalid_or_expired" }, { status: 401 }));
  await assert.rejects(api.pair("example-code"), (error) => {
    assert.equal(error.code, "pairing_code_invalid_or_expired");
    assert.deepEqual(error.request, { method: "POST", url: API_BASE + "/pair" });
    return true;
  });
});
