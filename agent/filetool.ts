import fs from "node:fs/promises";
import path from "node:path";

function isInside(root: string, target: string) {
    return target.startsWith(root + path.sep);
}

// realpath follows symlinks, so a link in a cloned repo cannot point outside
async function resolveWorkspacePath(
    workspace: string,
    filePath: string
) {
    const workspacePath = await fs.realpath(workspace);
    const targetPath = await fs.realpath(path.resolve(workspacePath, filePath));

    if (!isInside(workspacePath, targetPath)) {
        throw new Error("Path is outside workspace");
    }

    const parts = path.relative(workspacePath, targetPath).split(path.sep);

    if (parts.some(part => part.toLowerCase() === ".git")) {
        throw new Error("The .git folder is not allowed");
    }

    return targetPath;
}

export async function readFile(
    workspace: string,
    filePath: string
) {
    const fullPath = await resolveWorkspacePath(
        workspace,
        filePath
    );

    return await fs.readFile(
        fullPath,
        "utf-8"
    );
}

export async function editFile(
    workspace: string,
    filePath: string,
    oldCode: string,
    newCode: string
) {
    if (!oldCode) {
        throw new Error("oldCode cannot be empty");
    }

    const fullPath = await resolveWorkspacePath(
        workspace,
        filePath
    );

    const content = await fs.readFile(
        fullPath,
        "utf-8"
    );

    const occurrences =
        content.split(oldCode).length - 1;

    if (occurrences !== 1) {
        throw new Error(
            `Expected exactly one occurrence in ${filePath}, found ${occurrences}`
        );
    }

    // a function, so "$&" or "$1" inside newCode is written as it is
    const updatedContent =
        content.replace(oldCode, () => newCode);

    await fs.writeFile(
        fullPath,
        updatedContent,
        "utf-8"
    );

    return {
        success: true,
        filePath
    };
}