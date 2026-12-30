import Parser from "tree-sitter";
import TypeScript from "tree-sitter-typescript";
import JavaScript from "tree-sitter-javascript";
import Python from "tree-sitter-python";
import Go from "tree-sitter-go";
import Java from "tree-sitter-java";
import Rust from "tree-sitter-rust";

import type { supportedLanguage } from "./languagedetector";

const parserRegistry = {
    typescript: TypeScript.typescript,
    tsx: TypeScript.tsx,
    javascript: JavaScript,
    python: Python,
    go: Go,
    java: Java,
    rust: Rust,
};

const parsers = new Map<supportedLanguage, Parser>();

export function createParser(language: supportedLanguage) {
    let parser = parsers.get(language);

    if (!parser) {
        parser = new Parser();
        parser.setLanguage(parserRegistry[language]);
        parsers.set(language, parser);
    }

    return parser;
}