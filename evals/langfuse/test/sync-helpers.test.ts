import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { datasetInput, datasetMetadata, mergeCaseIndex } from "../sync-helpers";

describe("sync helpers", () => {
  it("builds metadata keyed by case id", () => {
    const meta = datasetMetadata({
      id: "pol-1",
      suite: "policy",
      category: "benign",
      class: "known_good",
      source: "seed",
      input: {},
      expected: {},
      server: "github",
    });
    assert.equal(meta.case_id, "pol-1");
    assert.equal(meta.suite, "policy");
  });

  it("includes payload in dataset input", () => {
    const input = datasetInput({
      id: "rtr-1",
      suite: "router",
      category: "code_signal",
      class: "routing",
      source: "seed",
      config: "adr-0002",
      input: { body: { messages: [] } },
      expected: {},
    });
    assert.equal(input.config, "adr-0002");
    assert.deepEqual(input.payload, { body: { messages: [] } });
  });

  it("mergeCaseIndex replaces existing case id", () => {
    const map = mergeCaseIndex(new Map([["a", "id-1"]]), "a", "id-2");
    assert.equal(map.get("a"), "id-2");
  });
});