
import { describe, expect, test } from "bun:test";
import { parseFileAST } from "../services/treeSitter";

describe("Tree-sitter AST parser", () => {
  test("extracts TypeScript declarations", () => {
    const code = `
      import { PrismaClient } from "@prisma/client";

      export function getUser(id: string) {
        return id;
      }

      class UserService {
        findUser() {
          return null;
        }
      }

      const calculate = (a: number, b: number) => a + b;
    `;

    const chunks = parseFileAST(code, "user.ts");

    expect(chunks.some(c => c.name === "getUser")).toBe(true);
    expect(chunks.some(c => c.name === "UserService")).toBe(true);
    expect(chunks.some(c => c.name === "findUser")).toBe(true);
    expect(chunks.some(c => c.name === "calculate")).toBe(true);
    expect(chunks.some(c => c.kind === "import")).toBe(true);
  });

  test("extracts Python functions", () => {
    const code = `
def calculate(a, b):
    return a + b

class User:
    def get_user(self):
        return None
    `;

    const chunks = parseFileAST(code, "user.py");

    expect(chunks.some(c => c.name === "calculate")).toBe(true);
    expect(chunks.some(c => c.name === "User")).toBe(true);
  });

  test("ignores unsupported files", () => {
    expect(
      parseFileAST("some content", "README.md")
    ).toEqual([]);
  });
});
