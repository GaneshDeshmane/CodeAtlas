
import { describe, it, expect, vi } from "vitest";
import OpenAI from "openai";
import { generateEmbedding } from "../services/retrieval";

describe("generateEmbedding", () => {

  it("should generate an embedding successfully", async () => {
    const mockEmbedding = [0.12, 0.45, 0.78, 0.91];

    const mockClient = {
      embeddings: {
        create: vi.fn().mockResolvedValue({
          data: [
            {
              embedding: mockEmbedding,
            },
          ],
        }),
      },
    } as unknown as OpenAI;

    const result = await generateEmbedding(
      "Explain edge caching",
      mockClient
    );

    expect(result).toEqual(mockEmbedding);
  });

  it("should pass the correct query to the API", async () => {
    const mockCreate = vi.fn().mockResolvedValue({
      data: [{ embedding: [0.1, 0.2, 0.3] }],
    });

    const mockClient = {
      embeddings: {
        create: mockCreate,
      },
    } as unknown as OpenAI;

    await generateEmbedding("What is PostgreSQL?", mockClient);

    expect(mockCreate).toHaveBeenCalledWith({
      model: "nvidia/nv-embedqa-e5-v5",
      input: "What is PostgreSQL?",
    });
  });

  it("should reject an empty query", async () => {
    await expect(
      generateEmbedding("")
    ).rejects.toThrow("Query cannot be empty");
  });

  it("should reject whitespace-only queries", async () => {
    await expect(
      generateEmbedding("   ")
    ).rejects.toThrow("Query cannot be empty");
  });

  it("should throw when API request fails", async () => {
    const mockClient = {
      embeddings: {
        create: vi.fn().mockRejectedValue(
          new Error("NVIDIA API error")
        ),
      },
    } as unknown as OpenAI;

    await expect(
      generateEmbedding("Test query", mockClient)
    ).rejects.toThrow("NVIDIA API error");
  });

  it("should reject an empty embedding response", async () => {
    const mockClient = {
      embeddings: {
        create: vi.fn().mockResolvedValue({
          data: [{ embedding: [] }],
        }),
      },
    } as unknown as OpenAI;

    await expect(
      generateEmbedding("Test query", mockClient)
    ).rejects.toThrow("Failed to generate embedding");
  });

});
