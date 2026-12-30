
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { storeRepo } from "../services/embedding";

const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

const TEST_REPO = "https://github.com/GaneshDeshmane/llm-orchestrator";

describe("storeRepo integration test", () => {

    beforeAll(async () => {
        if (!process.env.DATABASE_URL) {
            throw new Error("DATABASE_URL is missing");
        }
        await prisma.$connect();
    });

    test("should process repository and store files, chunks and embeddings", async () => {

        await storeRepo(TEST_REPO);

        // 1. Check repository
        const repository = await prisma.repository.findFirst({
            where: {
                url: TEST_REPO,
            },
            orderBy: {
                createdAt: "desc",
            },
        });

        expect(repository).not.toBeNull();

        if (!repository) {
            throw new Error("Repository was not stored");
        }

        // 2. Check files
        const files = await prisma.files.findMany({
            where: {
                repositoryId: repository.id,
            },
        });

        expect(files.length).toBeGreaterThan(0);

        // 3. Check chunks
        const chunks = await prisma.chunk.findMany({
            where: {
                filesId: {
                    in: files.map(file => file.id),
                },
            },
        });

        expect(chunks.length).toBeGreaterThan(0);

        // 4. Validate chunk content
        for (const chunk of chunks) {
            expect(chunk.content.length).toBeGreaterThan(0);
            expect(chunk.position).toBeGreaterThanOrEqual(0);
        }

        console.log({
            repository: repository.name,
            files: files.length,
            chunks: chunks.length,
        });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

});
