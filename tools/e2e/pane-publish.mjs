// Operator publish of runbook v2 for one named request, for the Claude-pane pass. The pane cannot
// answer the provider's native confirm(); this accepts it, as gate2's operator step does. Demo
// site only; prints the response for the named reference.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { publishVersionTwo, serveLocal } from "./local.mjs";

const reference = process.argv[2];
if (!/^REQ-[0-9A-F]{6}$/.test(reference ?? "")) { console.error("Give REQ-XXXXXX"); process.exit(2); }
const context = await chromium.launchPersistentContext(mkdtempSync(path.join(os.tmpdir(), "pane-pub-")), { headless: true, viewport: { width: 1280, height: 1000 } });
await serveLocal(context);
const page = context.pages()[0] || (await context.newPage());
page.on("dialog", (dialog) => dialog.accept());
await publishVersionTwo(page, "https://handover-outgoing-provider.vercel.app/", reference);
const after = await (await fetch(`https://handover-outgoing-provider.vercel.app/api/evidence?id=backup-restore&version=2&reference=${reference}`)).json().catch(() => null);
console.log(JSON.stringify({ reference, version: after?.version ?? null, hash: after?.hash ?? null, reason: after?.reason ?? null }));
await context.close();
