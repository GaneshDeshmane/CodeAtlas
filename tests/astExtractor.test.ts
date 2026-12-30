
import { describe, expect, test } from "bun:test";
import { extractAST } from "../services/astExtractor";

describe("CodeAtlas AST Extractor", () => {

    test("should extract TypeScript function", () => {
        const source = `
            function getUser(id: number) {
                return id;
            }
        `;

        const chunks = extractAST(source, "typescript");

        expect(chunks.some(c => c.name === "getUser")).toBe(true);
        expect(chunks.some(c => c.type === "function_declaration")).toBe(true);
    });

    test("should extract TypeScript class", () => {
        const source = `
            class UserService {
                findUser(id: number) {
                    return id;
                }
            }
        `;

        const chunks = extractAST(source, "typescript");

        expect(chunks.some(c => c.name === "UserService")).toBe(true);
    });

    test("should extract class method", () => {
        const source = `
            class Calculator {
                multiply(a: number, b: number) {
                    return a * b;
                }
            }
        `;

        const chunks = extractAST(source, "typescript");

        expect(chunks.some(c => c.name === "multiply")).toBe(true);
    });

    test("should extract Python function", () => {
        const source = `
def greet(name):
    return "Hello " + name
        `;

        const chunks = extractAST(source, "python");

        expect(chunks.some(c => c.name === "greet")).toBe(true);
    });

    test("should extract Python class", () => {
        const source = `
class User:
    def get_user(self):
        return self
        `;

        const chunks = extractAST(source, "python");

        expect(chunks.some(c => c.name === "User")).toBe(true);
    });

    test("should extract Go function", () => {
        const source = `
package main

func getUser(id int) int {
    return id
}
        `;

        const chunks = extractAST(source, "go");

        expect(chunks.some(c => c.name === "getUser")).toBe(true);
    });

    test("should extract Java method", () => {
        const source = `
class UserService {
    public int getUser(int id) {
        return id;
    }
}
        `;

        const chunks = extractAST(source, "java");

        expect(chunks.some(c => c.name === "getUser")).toBe(true);
    });

    test("should extract Rust function", () => {
        const source = `
fn get_user(id: i32) -> i32 {
    id
}
        `;

        const chunks = extractAST(source, "rust");

        expect(chunks.some(c => c.name === "get_user")).toBe(true);
    });

    test("should return empty array for empty source", () => {
        const chunks = extractAST("", "typescript");

        expect(chunks).toEqual([]);
    });

    test("should include correct line numbers", () => {
        const source = `
// comment
function hello() {
    return "hello";
}
        `;

        const chunks = extractAST(source, "typescript");

        const hello = chunks.find(c => c.name === "hello");

        expect(hello).toBeDefined();
        expect(hello?.startLine).toBe(3);
        expect(hello?.endLine).toBe(5);
    });

});
