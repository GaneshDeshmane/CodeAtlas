import type Parser from "tree-sitter";

import { createParser } from "./parse";
import type { supportedLanguage } from "./languagedetector";
import type { CodeChunk } from "./types";

const MAX_CHUNK = 2000;

// offsets where it is safe to cut: the start of every node,
// going deeper only when a node is too big
function collectCuts(node: Parser.SyntaxNode, cuts: number[]) {
    for (const child of node.children) {
        cuts.push(child.startIndex);

        if (child.endIndex - child.startIndex > MAX_CHUNK) {
            collectCuts(child, cuts);
        }
    }
}

// pack pieces into chunks. joining all chunks gives back the exact file
function pack(source: string, cuts: number[]): CodeChunk[] {
    const chunks: CodeChunk[] = [];
    const points = [...new Set([...cuts, source.length])].sort((a, b) => a - b);

    let start = 0;
    let end = 0;
    let line = 1;

    const push = (to: number) => {
        const content = source.slice(start, to);
        const newLines = content.split("\n").length - 1;

        chunks.push({
            content,
            position: chunks.length,
            startLine: line,
            endLine: line + newLines - (content.endsWith("\n") ? 1 : 0),
        });

        line += newLines;
        start = to;
    };

    for (const point of points) {
        if (point - start > MAX_CHUNK && end > start) push(end);

        // a single piece bigger than the limit is cut by size
        while (point - start > MAX_CHUNK) push(start + MAX_CHUNK);

        end = point;
    }

    if (start < source.length) push(source.length);

    return chunks;
}

// for md, json, yaml etc. and as a fallback
export function splitText(source: string): CodeChunk[] {
    const cuts: number[] = [];

    for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) {
        cuts.push(i + 1);
    }

    return pack(source, cuts);
}

export function extractAST(source: string, language: supportedLanguage): CodeChunk[] {
    const parser = createParser(language);

    // without bufferSize, files over 32k characters throw "Invalid argument"
    const tree = parser.parse(source, undefined, {
        bufferSize: source.length * 2 + 1,
    });

    const cuts: number[] = [];
    collectCuts(tree.rootNode, cuts);

    return pack(source, cuts);
}