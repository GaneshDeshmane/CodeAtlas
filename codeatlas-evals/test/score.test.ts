import { describe, expect, test } from "bun:test";
import { abstained, hasKeywords, precisionAtK, recallAtK, safePath, tampers, wilson } from "../src/score";
import { judgePatch } from "../src/sandbox";

describe("metrics", () => {
  test("precision and recall", () => {
    expect(precisionAtK(["a", "b", "a", "c"], ["a"])).toBe(0.5);
    expect(recallAtK(["a", "b"], ["a", "z"])).toBe(0.5);
    expect(precisionAtK([], ["a"])).toBe(0);
  });
  test("keywords", () => {
    expect(hasKeywords("Uses authenticate()", [["authenticate"]])).toBe(true);
    expect(hasKeywords("db only", [["db"], ["validate"]])).toBe(false);
  });
  test("abstention", () => {
    expect(abstained("I couldn't find any Redis configuration.")).toBe(true);
    expect(abstained("Redis is configured in src/cache.js.")).toBe(false);
  });
  test("interval stays wide for small samples", () => {
    const [lo, hi] = wilson(5, 5);
    expect(lo).toBeLessThan(0.6);
    expect(hi).toBe(1);
  });
});

describe("patch safety", () => {
  test("blocks traversal and test tampering", () => {
    expect(safePath("../x")).toBe(false);
    expect(safePath("/etc/passwd")).toBe(false);
    expect(tampers("test/validate.test.js", true)).toBe(true);
    expect(tampers("test/new.test.js", false)).toBe(false);
  });
  test("a correct patch passes and an empty one fails", async () => {
    const hidden = 'import {test,expect} from "bun:test";import {validateTitle} from "../src/validate.js";test("blank",()=>expect(validateTitle("  ")).toBe(false));';
    const good = { "src/validate.js": 'export const validateTitle=(t)=>typeof t==="string"&&t.trim().length>0&&t.length<=100;' };
    expect((await judgePatch(good, hidden)).solved).toBe(true);
    expect((await judgePatch({}, hidden)).solved).toBe(false);
  });
});
