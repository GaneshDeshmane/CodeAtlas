import { test, expect } from "bun:test";
import { validateTitle } from "../src/validate.js";
test("rejects empty title", () => expect(validateTitle("")).toBe(false));
test("accepts normal title", () => expect(validateTitle("a")).toBe(true));
