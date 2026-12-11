import { describe, test, expect } from "bun:test";
import { PassThrough } from "node:stream";
import { promptBoolean, readLineFromStream } from "./prompt";

const noop = () => {};

const lineReader = (value: string | null): (() => Promise<string | null>) => () => Promise.resolve(value);

describe("promptBoolean", () => {
  test.each([
    ["y", true],
    ["Y", true],
    ["  y  ", true],
  ] as const)("returns true when user enters %j", async (input, expected) => {
    const result = await promptBoolean("Question?", false, lineReader(input), noop);
    expect(result).toBe(expected);
  });

  test.each([
    ["n", false],
    ["yes", false],
    ["", false],
  ] as const)("returns false when user enters %j", async (input, expected) => {
    const result = await promptBoolean("Question?", false, lineReader(input), noop);
    expect(result).toBe(expected);
  });

  test("returns defaultValue when EOF (null)", async () => {
    const result = await promptBoolean("Question?", false, lineReader(null), noop);
    expect(result).toBe(false);
  });

  test("returns true as defaultValue when EOF and defaultValue=true", async () => {
    const result = await promptBoolean("Question?", true, lineReader(null), noop);
    expect(result).toBe(true);
  });

});

describe("readLineFromStream", () => {
  test("reads a line up to newline", async () => {
    const stream = new PassThrough();
    const p = readLineFromStream(stream);
    stream.write("hello\n");
    expect(await p).toBe("hello");
  });

  test("accumulates multi-chunk data before newline", async () => {
    const stream = new PassThrough();
    const p = readLineFromStream(stream);
    stream.write("hel");
    stream.write("lo\n");
    expect(await p).toBe("hello");
  });

  test("returns null on empty EOF", async () => {
    const stream = new PassThrough();
    const p = readLineFromStream(stream);
    stream.end();
    expect(await p).toBeNull();
  });

  test("returns partial data on EOF without newline", async () => {
    const stream = new PassThrough();
    const p = readLineFromStream(stream);
    stream.write("no newline");
    stream.end();
    expect(await p).toBe("no newline");
  });

  test("returns only first line when multiple lines sent", async () => {
    const stream = new PassThrough();
    const p = readLineFromStream(stream);
    stream.write("first\nsecond");
    expect(await p).toBe("first");
  });
});