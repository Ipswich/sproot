import { Request, Response } from "express";
import { assert } from "chai";
import sinon from "sinon";
import { IEntryTagsRepository } from "../../../../database/repositories/journals/tags/IEntryTagsRepository";
import { TagNameTakenError } from "../../../../database/repositories/journals/tags/TagNameTakenError";
import EntryTagManager from "../../../../journals/managers/EntryTagManager";
import { getAsync, addAsync, updateAsync, deleteAsync } from "../handlers/JournalEntryTagHandlers";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";

function createMockEntryTagsRepo(): IEntryTagsRepository {
  const stub = () => sinon.stub();
  return {
    getTagsAsync: stub(),
    addTagAsync: stub(),
    updateTagAsync: stub(),
    deleteTagAsync: stub(),
    getLookupsAsync: stub(),
    addLookupAsync: stub(),
    deleteLookupAsync: stub(),
  };
}

describe("JournalEntryTagHandlers.ts tests", () => {
  describe("getAsync", () => {
    it("should return 200 and entry tags", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er1" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).resolves([
        { id: 1, name: "et", color: null },
      ]);

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
        },
      } as unknown as Request;

      const success = (await getAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.exists(success.content);
      assert.isArray(success.content.data);
      assert.deepEqual(success.content.data, [{ id: 1, name: "et", color: null }]);
    });

    it("should return 503 when DB fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er1" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).rejects(new Error("boom2"));

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
          originalUrl: "/api/v2/journal/entries/tags",
        },
      } as unknown as Request;

      const error = (await getAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      const err = error.error;
      assert.equal(err.name, "Service Unavailable");
      assert.isArray(err.details);
      assert.include(err.details[0], "boom2");
    });
  });

  describe("addAsync", () => {
    it("should return 201 and the created entry tag", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er2" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.addTagAsync as sinon.SinonStub).resolves(7);

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
        },
        body: { name: "etag", color: null },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.exists(success.content);
      assert.isObject(success.content.data);
      assert.deepEqual(success.content.data, { id: 7, name: "etag", color: null });
    });

    it("should return 503 when DB fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er3" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.addTagAsync as sinon.SinonStub).rejects(new Error("addFail2"));

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
          originalUrl: "/api/v2/journal/entries/tags",
        },
        body: { name: "n" },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      const err = error.error;
      assert.equal(err.name, "Service Unavailable");
      assert.isArray(err.details);
      assert.include(err.details[0], "addFail2");
    });
  });

  describe("updateAsync", () => {
    it("should return 404 when tag not found", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er4" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).resolves([]);

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
        },
        params: { tagId: "2" },
        body: {},
        originalUrl: "/api/v2/journal/entries/tags",
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
    });

    it("should return 200 and the updated entry tag", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er5" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).resolves([
        { id: 3, name: "old", color: null },
      ]);
      (mockEntryTagsRepo.updateTagAsync as sinon.SinonStub).resolves();

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
        },
        params: { tagId: "3" },
        body: { name: "n", color: "#111" },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.exists(success.content);
      assert.isObject(success.content.data);
      assert.deepEqual(success.content.data, { id: 3, name: "n", color: "#111" });
    });

    it("should return 503 when update fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er6" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).resolves([
        { id: 4, name: "a", color: null },
      ]);
      (mockEntryTagsRepo.updateTagAsync as sinon.SinonStub).rejects(new Error("updFail"));

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
          originalUrl: "/api/v2/journal/entries/tags",
        },
        params: { tagId: "4" },
        body: { name: "b" },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      const err = error.error;
      assert.equal(err.name, "Service Unavailable");
      assert.isArray(err.details);
      assert.include(err.details[0], "updFail");
    });
  });

  describe("deleteAsync", () => {
    it("should return 404 when tag not found", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er7" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).resolves([]);

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
        },
        params: { tagId: "9" },
        originalUrl: "/api/v2/journal/entries/tags",
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
    });

    it("should return 200 and delete the entry tag", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er8" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).resolves([
        { id: 10, name: "t", color: null },
      ]);
      (mockEntryTagsRepo.deleteTagAsync as sinon.SinonStub).resolves();

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
        },
        params: { tagId: "10" },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
    });

    it("should return 503 when delete fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "er9" } },
      } as unknown as Response;
      const mockEntryTagsRepo = createMockEntryTagsRepo();
      const entryTagManager = new EntryTagManager(mockEntryTagsRepo);
      (mockEntryTagsRepo.getTagsAsync as sinon.SinonStub).resolves([
        { id: 11, name: "t", color: null },
      ]);
      (mockEntryTagsRepo.deleteTagAsync as sinon.SinonStub).rejects(new Error("delFail2"));

      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { entryTagManager } : undefined),
          originalUrl: "/api/v2/journal/entries/tags",
        },
        params: { tagId: "11" },
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      const err = error.error;
      assert.equal(err.name, "Service Unavailable");
      assert.isArray(err.details);
      assert.include(err.details[0], "delFail2");
    });
  });

  describe("a name that is already taken", () => {
    const response = {
      locals: { defaultProperties: { timestamp: "now", requestId: "r" } },
    } as unknown as Response;
    const conflict = {
      statusCode: 409,
      error: {
        name: "Conflict",
        url: "/api/v2/tags",
        details: ["The tag name Ferns is already in use."],
      },
      timestamp: "now",
      requestId: "r",
    };

    function setUp() {
      const repository = createMockEntryTagsRepo();
      (repository.getTagsAsync as sinon.SinonStub).resolves([{ id: 3, name: "old", color: null }]);
      const entryTagManager = new EntryTagManager(repository);
      const request = {
        app: { get: () => ({ entryTagManager }) },
        params: { tagId: "3" },
        body: { name: "Ferns" },
        originalUrl: "/api/v2/tags",
      } as unknown as Request;
      return { repository, request };
    }

    it("should return 409 when creating a tag", async () => {
      const { repository, request } = setUp();
      (repository.addTagAsync as sinon.SinonStub).rejects(new TagNameTakenError("Ferns"));

      assert.deepEqual(await addAsync(request, response), conflict);
    });

    it("should return 409 when renaming a tag", async () => {
      const { repository, request } = setUp();
      (repository.updateTagAsync as sinon.SinonStub).rejects(new TagNameTakenError("Ferns"));

      assert.deepEqual(await updateAsync(request, response), conflict);
    });
  });
});
