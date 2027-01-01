#!/usr/bin/env node
// Make a new owner key. The key opens the paper counts and the visit log on the homepage.
//
//   node scripts/new-owner-key.mjs
//
// It writes the key's digest into script.js and the Worker, and prints the private link once. The
// key itself is saved nowhere. Publish both files, then open the link once in each of your browsers.

import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";

const FILES = ["../script.js", "../cloudflare/visit-counter/worker.js"].map((file) => new URL(file, import.meta.url));
const LINE = /const OWNER_DIGEST = "[0-9a-f]{64}";/;

const key = randomBytes(24).toString("base64url");
const digest = createHash("sha256").update(key).digest("hex");
const texts = await Promise.all(FILES.map((file) => fs.readFile(file, "utf8")));
if (!texts.every((text) => LINE.test(text))) {
  throw new Error("OWNER_DIGEST is missing from script.js or worker.js. Nothing was changed.");
}
await Promise.all(FILES.map((file, k) => fs.writeFile(file, texts[k].replace(LINE, `const OWNER_DIGEST = "${digest}";`))));

console.log(`
Your private link. Save it now, for example in your password manager. It is not shown again:

  https://ustczzl.github.io/#owner=${key}

It works once the site and the counter have been published. Older links stop working then.
`);
