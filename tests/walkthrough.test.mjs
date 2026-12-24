// The new provider's "See how the test works" must show what lib/drill.js really does.
import assert from "node:assert/strict";
import test from "node:test";

import { execute } from "../sites/incoming-provider/lib/drill.js";
import { compileDrillPlan } from "../sites/incoming-provider/lib/handover-contract.js";
import { FRAMES } from "../sites/incoming-provider/walkthrough.js";
import { getVersion } from "../sites/outgoing-provider/lib/evidence.js";

for (const [version, result] of [[1, "fail"], [2, "pass"]]) {
  test(`walkthrough frames for version ${version} match the drill`, async () => {
    const run = execute(compileDrillPlan((await getVersion("backup-restore", version)).document));
    const frames = FRAMES.filter((frame) => frame.version === version);
    assert.deepEqual(frames.map((frame) => [frame.op, frame.back]), run.log.map((entry) => [entry.op, entry.rows]));
    assert.equal(run.result, result);
    assert.equal(frames.at(-1).result, result === "pass" ? "passed" : "failed");
  });
}
