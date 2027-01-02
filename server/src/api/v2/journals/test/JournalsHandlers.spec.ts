import { MockSprootDB } from "../../../../test/stubs";
import { Journal } from "../../../../journals/Journal";
import { Request, Response } from "express";
import { assert } from "chai";
import sinon from "sinon";
import JournalManager from "../../../../journals/managers/JournalManager";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import {
  getAsync,
  getByIdAsync,
  addAsync,
  updateAsync,
  deleteAsync,
  addTagAsync,
  removeTagAsync,
} from "../handlers/JournalsHandlers";

describe("JournalsHandlers.ts tests", () => {
  afterEach(() => sinon.restore());

  function stubJournalsMethods(sprootDB: MockSprootDB) {
    const mockEntryTagsRepo = {
      getTagsAsync: sinon.stub(),
      addTagAsync: sinon.stub(),
      updateTagAsync: sinon.stub(),
      deleteTagAsync: sinon.stub(),
      getLookupsAsync: sinon.stub(),
      addLookupAsync: sinon.stub(),
      deleteLookupAsync: sinon.stub(),
    };

    const mockEntriesRepo = {
      getEntriesAsync: sinon.stub(),
      getEntryAsync: sinon.stub(),
      addEntryAsync: sinon.stub(),
      updateEntryAsync: sinon.stub(),
      deleteEntryAsync: sinon.stub(),
      tags: mockEntryTagsRepo,
    };

    const mockJournalTagsRepo = {
      getTagsAsync: sinon.stub(),
      addTagAsync: sinon.stub(),
      updateTagAsync: sinon.stub(),
      deleteTagAsync: sinon.stub(),
      getLookupsAsync: sinon.stub(),
      addLookupAsync: sinon.stub(),
      deleteLookupAsync: sinon.stub(),
    };

    const journals = {
      getAllAsync: sinon.stub(),
      getByIdAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
      entries: mockEntriesRepo,
      tags: mockJournalTagsRepo,
    } as unknown as MockSprootDB["journals"];

    sprootDB.journals = journals;
  }

  describe("getAsync", () => {
    it("should return 200 with journals", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r1" } },
      } as unknown as Response;

      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);

      const journals = [
        {
          id: 1,
          title: "j",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getAllAsync as sinon.SinonStub).resolves(journals);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([
        { id: 3, name: "x", color: null },
      ]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);

      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: {},
      } as unknown as Request;

      const success = (await getAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.isArray(success.content?.data);
      assert.strictEqual((success.content?.data as Array<{ journal: Journal }>)[0]!.journal.id, 1);
    });

    it("should return 503 when DB fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r4" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.getAllAsync as sinon.SinonStub).rejects(new Error("boom"));
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        originalUrl: "/api/v2/journals",
        params: {},
      } as unknown as Request;

      const error = (await getAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.error.name, "Service Unavailable");
      assert.include(error.error.details[0], "boom");
    });
  });

  describe("getByIdAsync", () => {
    it("should return 404 when specific journal not found", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r3" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([
        { id: 9, name: "tag", color: null },
      ]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);

      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "9" },
        originalUrl: "/api/v2/journals/9",
      } as unknown as Request;

      const error = (await getByIdAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.error.name, "Not Found");
      assert.includeMembers(error.error.details, [`Journal with ID 9 not found.`]);
    });

    it("should return 200 and the journal with its tags", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r3" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const time = new Date();
      const journal = {
        id: 9,
        title: "Fern",
        description: null,
        icon: null,
        color: null,
        archived: false,
        archivedAt: null,
        createdAt: time,
        editedAt: time,
      };
      const tag = { id: 3, name: "x", color: null };
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).withArgs(9).resolves([journal]);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([tag]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([
        { id: 1, journalId: 9, tagId: 3 },
      ]);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "9" },
      } as unknown as Request;

      const success = (await getByIdAsync(mockRequest, mockResponse)) as SuccessResponse<unknown>;

      assert.equal(success.statusCode, 200);
      const savedAt = time.toISOString();
      assert.deepEqual(success.content?.data, {
        journal: { ...journal, createdAt: savedAt, editedAt: savedAt },
        tags: [tag],
      });
    });

    it("should return 503 when DB fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r4" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).rejects(new Error("boom"));
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        originalUrl: "/api/v2/journals/9",
        params: { journalId: "9" },
      } as unknown as Request;

      const error = (await getByIdAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 503);
      assert.deepEqual(error.error.details, ["Failed to retrieve journals: boom"]);
    });
  });

  describe("addAsync", () => {
    it("should save an empty description, icon and color as null, and when it was archived", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r5" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const addStub = (sprootDB.journals.addAsync as sinon.SinonStub).resolves(7);
      const journalManager = new JournalManager(sprootDB.journals);

      for (const empty of ["", null, undefined]) {
        for (const archived of [true, false]) {
          const mockRequest = {
            app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
            body: { title: "Fern", description: empty, icon: empty, color: empty, archived },
          } as unknown as Request;

          const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse<Journal>;

          const startDate = addStub.lastCall.args[4] as Date;
          assert.deepEqual(addStub.lastCall.args, ["Fern", null, null, null, startDate, archived]);
          const savedAt = startDate.toISOString();
          assert.deepEqual(success.content?.data as unknown, {
            id: 7,
            title: "Fern",
            description: null,
            icon: null,
            color: null,
            archived,
            createdAt: savedAt,
            editedAt: savedAt,
            archivedAt: archived ? savedAt : null,
          });
        }
      }
    });

    it("should return 201 and the created journal", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r5" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.addAsync as sinon.SinonStub).resolves(7);
      const journalManager = new JournalManager(sprootDB.journals);

      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        body: { title: "New Journal", description: "d", icon: null, color: null, archived: false },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse<Journal>;
      assert.equal(success.statusCode, 201);
      assert.equal(success.content?.data.id, 7);
      assert.equal(success.content?.data.title, "New Journal");
    });

    it("should return 503 when DB fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r7" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.addAsync as sinon.SinonStub).rejects(new Error("create fail"));
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        body: { title: "x" },
        originalUrl: "/api/v2/journals",
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.error.name, "Service Unavailable");
      assert.include(error.error.details[0], "create fail");
    });
  });

  describe("updateAsync", () => {
    it("should return 404 when journal not found", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r9" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves([]);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "5" },
        body: {},
        originalUrl: "/api/v2/journals/5",
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.includeMembers(error.error.details, [`Journal with ID 5 not found.`]);
    });

    it("should return 400 when trying to change archived journal", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r10" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const existing = [
        {
          id: 6,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: true,
          archivedAt: new Date(),
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(existing);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      const journalManager = new JournalManager(sprootDB.journals);

      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "6" },
        body: { archived: true },
        originalUrl: "/api/v2/journals/6",
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.error.name, "Bad Request");
      assert.includeMembers(error.error.details, [
        "Journal is archived; archive must be false to make changes.",
      ]);
    });

    it("should return 200 and the updated journal", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r11" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const existing = [
        {
          id: 8,
          title: "old",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(existing);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.updateAsync as sinon.SinonStub).resolves();
      const journalManager = new JournalManager(sprootDB.journals);

      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "8" },
        body: { title: "new" },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse)) as SuccessResponse<Journal>;
      assert.equal(success.statusCode, 200);
      assert.equal(success.content?.data.title, "new");
    });

    it("should keep what is left out, and clear what is null or empty", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r11" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const existing = {
        id: 8,
        title: "Fern",
        description: "Care",
        icon: "leaf",
        color: "#00ff00",
        archived: true,
        archivedAt: new Date(),
        createdAt: new Date(),
        editedAt: new Date(),
      };
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves([existing]);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      const updateStub = (sprootDB.journals.updateAsync as sinon.SinonStub).resolves();
      const journalManager = new JournalManager(sprootDB.journals);
      const { title, description, icon, color } = existing;

      for (const [body, expected] of [
        [
          { archived: false },
          { title, description, icon, color, archived: false, archivedAt: null },
        ],
        [
          { archived: false, description: null, icon: null, color: null },
          { title, description: null, icon: null, color: null },
        ],
        [
          { archived: false, description: "", icon: "", color: "" },
          { title, description: null, icon: null, color: null },
        ],
      ] as const) {
        const mockRequest = {
          app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
          params: { journalId: "8" },
          body,
        } as unknown as Request;

        const success = (await updateAsync(mockRequest, mockResponse)) as SuccessResponse<Journal>;

        assert.equal(success.statusCode, 200);
        assert.deepInclude(updateStub.lastCall.args[0], expected);
        assert.deepInclude(success.content!.data, expected);
      }
    });

    it("should return 503 when update fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r12" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const existing = [
        {
          id: 12,
          title: "x",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(existing);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.updateAsync as sinon.SinonStub).rejects(new Error("update fail"));
      const journalManager = new JournalManager(sprootDB.journals);

      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "12" },
        body: { title: "y" },
        originalUrl: "/api/v2/journals/12",
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.error.name, "Service Unavailable");
      assert.include(error.error.details[0], "update fail");
    });
  });

  describe("deleteAsync", () => {
    it("should return 404 when not found", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r14" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves([]);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "2" },
        originalUrl: "/api/v2/journals/2",
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.includeMembers(error.error.details, [`Journal with ID 2 not found.`]);
    });

    it("should return 200 and delete the journal", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r15" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const existing = [
        {
          id: 3,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(existing);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.deleteAsync as sinon.SinonStub).resolves();
      const journalManager = new JournalManager(sprootDB.journals);

      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "3" },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.include(success.content?.data as string, "successfully deleted");
    });

    it("should return 503 when delete fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r16" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const existing = [
        {
          id: 4,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(existing);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.deleteAsync as sinon.SinonStub).rejects(new Error("del fail"));
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { journalManager } : undefined),
          originalUrl: "/api/v2/journals/4",
        },
        params: { journalId: "4" },
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.error.name, "Service Unavailable");
      assert.include(error.error.details[0], "del fail");
    });
  });

  describe("addTagAsync", () => {
    it("should return 404 when journal not found for addTagAsync", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r18" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves([]);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { journalManager } : undefined),
          originalUrl: "/api/v2/journals/1/tags",
        },
        params: { journalId: "1" },
        body: { tagId: 2 },
      } as unknown as Request;

      const error = (await addTagAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.includeMembers(error.error.details, [`Journal with ID 1 not found.`]);
    });

    it("should return 200 when tag already present", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r19" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const journals = [
        {
          id: 5,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(journals);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([
        { id: 2, name: "x", color: null },
      ]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([
        { journalId: 5, tagId: 2 },
      ]);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "5" },
        body: { tagId: 2 },
      } as unknown as Request;

      const success = (await addTagAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.include(success.content?.data as string, "already has tag");
    });

    it("should return 200 and add the tag to the journal", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r20" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const journals = [
        {
          id: 6,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(journals);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.addLookupAsync as sinon.SinonStub).resolves(1);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: {
          get: (k: string) =>
            k === "journalService"
              ? {
                  journalManager,
                  journalTagManager: {
                    getTagsAsync: async () => [{ id: 3, name: "x", color: null }],
                  },
                }
              : undefined,
        },
        params: { journalId: "6" },
        body: { tagId: 3 },
      } as unknown as Request;

      const success = (await addTagAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.include(success.content?.data as string, "added to journal");
    });

    it("should return 503 when addTag fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r21" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const journals = [
        {
          id: 7,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(journals);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.addLookupAsync as sinon.SinonStub).rejects(new Error("addtag fail"));
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: {
          get: (k: string) =>
            k === "journalService"
              ? {
                  journalManager,
                  journalTagManager: {
                    getTagsAsync: async () => [{ id: 9, name: "tag", color: null }],
                  },
                }
              : undefined,
          originalUrl: "/api/v2/journals/7/tags",
        },
        params: { journalId: "7" },
        body: { tagId: 9 },
      } as unknown as Request;

      const error = (await addTagAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.error.name, "Service Unavailable");
      assert.include(error.error.details[0], "addtag fail");
    });
  });

  describe("removeTagAsync", () => {
    it("should return 404 when journal not found for removeTagAsync", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r23" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves([]);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { journalManager } : undefined),
          originalUrl: "/api/v2/journals/1/tags/2",
        },
        params: { journalId: "1", tagId: "2" },
      } as unknown as Request;

      const error = (await removeTagAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.includeMembers(error.error.details, [`Journal with ID 1 not found.`]);
    });

    it("should return 404 when tag not attached for removeTagAsync", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r24" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const existing = [
        {
          id: 2,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(existing);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([]);
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { journalManager } : undefined),
          originalUrl: "/api/v2/journals/2/tags/9",
        },
        params: { journalId: "2", tagId: "9" },
      } as unknown as Request;

      const error = (await removeTagAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.includeMembers(error.error.details, [
        `Journal with ID 2 does not have tag with ID 9 and cannot be removed.`,
      ]);
    });

    it("should return 200 and remove the tag from the journal", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r25" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const journals = [
        {
          id: 3,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(journals);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([
        { id: 4, name: "tag", color: null },
      ]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([
        { journalId: 3, tagId: 4 },
      ]);
      (sprootDB.journals.tags.deleteLookupAsync as sinon.SinonStub).resolves();
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: { get: (k: string) => (k === "journalService" ? { journalManager } : undefined) },
        params: { journalId: "3", tagId: "4" },
      } as unknown as Request;

      const success = (await removeTagAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.include(success.content?.data as string, "removed from journal");
    });

    it("should return 503 when removeTag fails", async () => {
      const mockResponse = {
        locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "r26" } },
      } as unknown as Response;
      const sprootDB = createMockSprootDB();
      stubJournalsMethods(sprootDB);
      const journals = [
        {
          id: 11,
          title: "t",
          description: null,
          icon: null,
          color: null,
          archived: false,
          archivedAt: null,
          createdAt: new Date(),
          editedAt: new Date(),
        },
      ];
      (sprootDB.journals.getByIdAsync as sinon.SinonStub).resolves(journals);
      (sprootDB.journals.tags.getTagsAsync as sinon.SinonStub).resolves([
        { id: 6, name: "tag", color: null },
      ]);
      (sprootDB.journals.tags.getLookupsAsync as sinon.SinonStub).resolves([
        { journalId: 11, tagId: 6 },
      ]);
      (sprootDB.journals.tags.deleteLookupAsync as sinon.SinonStub).rejects(new Error("rem fail"));
      const journalManager = new JournalManager(sprootDB.journals);
      const mockRequest = {
        app: {
          get: (k: string) => (k === "journalService" ? { journalManager } : undefined),
          originalUrl: "/api/v2/journals/11/tags/6",
        },
        params: { journalId: "11", tagId: "6" },
      } as unknown as Request;

      const error = (await removeTagAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.error.name, "Service Unavailable");
      assert.include(error.error.details[0], "rem fail");
    });
  });
});

const createMockSprootDB = (): MockSprootDB => {
  const stub = () => sinon.stub();
  return {
    sensors: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      updateSensorCalibrationAsync: stub(),
      deleteAsync: stub(),
      addSensorReadingAsync: stub(),
      getSensorReadingsAsync: stub(),
      getBucketedSensorReadingsAsync: stub(),
      getDataAsync: stub(),
    },
    outputs: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
      updateLastOutputStateAsync: stub(),
      getLastOutputStateAsync: stub(),
      addOutputStateAsync: stub(),
      getOutputStatesAsync: stub(),
      getBucketedOutputStatesAsync: stub(),
      getDataAsync: stub(),
    },
    subcontrollers: {
      getAllAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    automations: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    actions: {
      output: {
        getAllAsync: stub(),
        getAsync: stub(),
        addAsync: stub(),
        getOutputActionAsync: stub(),
        getActionsByOutputIdAsync: stub(),
        updateAsync: stub(),
      },
      notification: {
        getAllAsync: stub(),
        getAsync: stub(),
        addAsync: stub(),
        getNotificationActionByIdAsync: stub(),
        updateAsync: stub(),
      },
    },
    conditions: {
      sensor: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      output: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      time: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      weekday: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      month: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      dateRange: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
    },
    camera: {
      getAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    users: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
      lockAdminIdsAsync: stub(),
      getByUsernameAsync: stub(),
      countAsync: stub(),
      addAsync: stub(),
    },
    userSessions: {
      addAsync: stub(),
      getActiveAsync: stub(),
      extendAsync: stub(),
      deleteAsync: stub(),
      deleteForUserAsync: stub(),
      deleteExpiredAsync: stub(),
    },
    deviceZones: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    system: {
      getAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    journals: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
      entries: {
        getEntriesAsync: stub(),
        getEntryAsync: stub(),
        addEntryAsync: stub(),
        updateEntryAsync: stub(),
        deleteEntryAsync: stub(),
        tags: {
          getTagsAsync: stub(),
          addTagAsync: stub(),
          updateTagAsync: stub(),
          deleteTagAsync: stub(),
          getLookupsAsync: stub(),
          addLookupAsync: stub(),
          deleteLookupAsync: stub(),
        },
      },
      tags: {
        getTagsAsync: stub(),
        addTagAsync: stub(),
        updateTagAsync: stub(),
        deleteTagAsync: stub(),
        getLookupsAsync: stub(),
        addLookupAsync: stub(),
        deleteLookupAsync: stub(),
      },
    },
  } as unknown as MockSprootDB;
};
