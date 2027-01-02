import { assert } from "chai";
import request from "supertest";
import { validateMiddlewareValues } from "../utils";
import { Knex } from "knex";
import { app, server } from "../setup";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";

describe("API Tests", function () {
  this.timeout(5000);

  describe("Journal Tag Routes", () => {
    let createdId: number;

    describe("POST", () => {
      it("should return 201 and create a journal tag", async () => {
        const response = await request(server)
          .post("/api/v2/tags/journals")
          .send({ name: "APITest Journal Tag", color: "#ff0000" })
          .expect(201);

        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data), 3);
        assert.containsAllKeys(content.data, ["id", "name", "color"]);
        assert.isNumber(content.data.id);
        assert.equal(content.data.name, "APITest Journal Tag");
        assert.equal(content.data.color, "#ff0000");
        createdId = content.data.id;
      });
    });

    describe("GET", () => {
      it("should return 200 and list journal tags", async () => {
        const response = await request(server).get("/api/v2/tags/journals").expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.isArray(content.data);
        const found = content.data.find((t: { id: number }) => t.id === createdId);
        assert.isObject(found);
        assert.lengthOf(Object.keys(found), 3);
        assert.deepInclude(found, {
          id: createdId,
          name: "APITest Journal Tag",
          color: "#ff0000",
        });
      });
    });

    describe("PATCH", () => {
      it("should return 200 and update a journal tag", async () => {
        const response = await request(server)
          .patch(`/api/v2/tags/journals/${createdId}`)
          .send({ name: "APITest Journal Tag Updated", color: "#00ff00" })
          .expect(200);

        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data), 3);
        assert.containsAllKeys(content.data, ["id", "name", "color"]);
        assert.equal(content.data.id, createdId);
        assert.equal(content.data.name, "APITest Journal Tag Updated");
        assert.equal(content.data.color, "#00ff00");
      });
    });

    describe("DELETE", () => {
      it("should return 200 and delete a journal tag", async () => {
        const deleteResponse = await request(server)
          .delete(`/api/v2/tags/journals/${createdId}`)
          .expect(200);
        validateMiddlewareValues(deleteResponse);
        assert.equal(deleteResponse.body.content.data, `Journal tag with ID ${createdId} deleted.`);

        const list = await request(server).get("/api/v2/tags/journals").expect(200);
        validateMiddlewareValues(list);
        const content = list.body["content"];
        const found = content.data.find((t: { id: number }) => t.id === createdId);
        assert.isUndefined(found);
      });
    });
  });

  describe("Entry Tag Routes", () => {
    let createdId: number;

    describe("POST", () => {
      it("should return 201 and create an entry tag", async () => {
        const response = await request(server)
          .post("/api/v2/tags/entries")
          .send({ name: "APITest Entry Tag", color: "#abcdef" })
          .expect(201);

        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data), 3);
        assert.containsAllKeys(content.data, ["id", "name", "color"]);
        assert.isNumber(content.data.id);
        assert.equal(content.data.name, "APITest Entry Tag");
        assert.equal(content.data.color, "#abcdef");
        createdId = content.data.id;
      });
    });

    describe("GET", () => {
      it("should return 200 and list entry tags", async () => {
        const response = await request(server).get("/api/v2/tags/entries").expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.isArray(content.data);
        const found = content.data.find((t: { id: number }) => t.id === createdId);
        assert.isObject(found);
        assert.lengthOf(Object.keys(found), 3);
        assert.deepInclude(found, {
          id: createdId,
          name: "APITest Entry Tag",
          color: "#abcdef",
        });
      });
    });

    describe("PATCH", () => {
      it("should return 200 and update an entry tag", async () => {
        const response = await request(server)
          .patch(`/api/v2/tags/entries/${createdId}`)
          .send({ name: "APITest Entry Tag Updated", color: "#123456" })
          .expect(200);

        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data), 3);
        assert.containsAllKeys(content.data, ["id", "name", "color"]);
        assert.equal(content.data.id, createdId);
        assert.equal(content.data.name, "APITest Entry Tag Updated");
        assert.equal(content.data.color, "#123456");
      });
    });

    describe("DELETE", () => {
      it("should return 200 and delete an entry tag", async () => {
        const deleteResponse = await request(server)
          .delete(`/api/v2/tags/entries/${createdId}`)
          .expect(200);
        validateMiddlewareValues(deleteResponse);
        assert.equal(
          deleteResponse.body.content.data,
          `Journal entry tag with ID ${createdId} deleted.`,
        );

        const list = await request(server).get("/api/v2/tags/entries").expect(200);
        validateMiddlewareValues(list);
        const content = list.body["content"];
        const found = content.data.find((t: { id: number }) => t.id === createdId);
        assert.isUndefined(found);
      });
    });
  });

  describe("Tag names that are already taken", () => {
    for (const path of ["/api/v2/tags/journals", "/api/v2/tags/entries"]) {
      it(`should return 409 for creating or renaming a tag at ${path}`, async () => {
        const createAsync = async (name: string): Promise<number> => {
          const response = await request(server).post(path).send({ name }).expect(201);
          return response.body["content"].data.id;
        };
        const takenId = await createAsync("APITest Taken");
        const otherId = await createAsync("APITest Other");
        try {
          const created = await request(server)
            .post(path)
            .send({ name: "APITest Taken" })
            .expect(409);
          const renamed = await request(server)
            .patch(`${path}/${otherId}`)
            .send({ name: "APITest Taken" })
            .expect(409);
          for (const response of [created, renamed]) {
            validateMiddlewareValues(response);
            assert.equal(response.body.error.name, "Conflict");
            assert.deepEqual(response.body.error.details, [
              "The tag name APITest Taken is already in use.",
            ]);
          }

          const list = await request(server).get(path).expect(200);
          const names = list.body["content"].data
            .filter(({ id }: { id: number }) => [takenId, otherId].includes(id))
            .map(({ name }: { name: string }) => name);
          assert.sameMembers(names, ["APITest Taken", "APITest Other"]);

          await request(server)
            .patch(`${path}/${takenId}`)
            .send({ name: "APITest Taken", color: "#000000" })
            .expect(200);
        } finally {
          await request(server).delete(`${path}/${takenId}`).expect(200);
          await request(server).delete(`${path}/${otherId}`).expect(200);
        }
      });
    }
  });

  describe("Journal Routes", () => {
    let journalId: number;

    describe("POST", () => {
      it("should return 201 and create a journal", async () => {
        const response = await request(server)
          .post("/api/v2/journals")
          .send({ title: "API Test Journal", description: "desc", archived: false })
          .expect(201);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data), 9);
        assert.containsAllKeys(content.data, [
          "id",
          "title",
          "description",
          "icon",
          "color",
          "archived",
          "archivedAt",
          "createdAt",
          "editedAt",
        ]);
        assert.isNumber(content.data.id);
        assert.equal(content.data.title, "API Test Journal");
        assert.equal(content.data.description, "desc");
        assert.isFalse(content.data.archived);
        assert.isNull(content.data.icon);
        assert.isNull(content.data.color);
        assert.isNull(content.data.archivedAt);
        assert.match(content.data.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        assert.match(content.data.editedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        journalId = content.data.id;
      });
    });

    describe("GET", () => {
      it("should return 200 and list journals", async () => {
        const response = await request(server).get("/api/v2/journals").expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.isArray(content.data);
        const found = content.data.find(
          (j: { id?: number; journal?: { id: number } }) =>
            (j.journal ? j.journal.id : j.id) === journalId,
        );
        assert.isObject(found);
        assert.lengthOf(Object.keys(found), 2);

        const journal = found.journal ?? found;
        assert.lengthOf(Object.keys(journal), 9);
        assert.equal(journal.id, journalId);
        assert.equal(journal.title, "API Test Journal");
        assert.equal(journal.description, "desc");
        assert.isFalse(journal.archived);
      });

      it("should return 200 and a single journal by id", async () => {
        const response = await request(server).get(`/api/v2/journals/${journalId}`).expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        const first = content.data;
        assert.lengthOf(Object.keys(first), 2);
        const journal = first.journal ?? first;
        assert.lengthOf(Object.keys(journal), 9);
        assert.equal(journal.id, journalId);
        assert.equal(journal.title, "API Test Journal");
        assert.equal(journal.description, "desc");
        assert.isFalse(journal.archived);
      });
    });

    describe("PATCH", () => {
      it("should return 200 and update the journal", async () => {
        const getResp = await request(server).get(`/api/v2/journals/${journalId}`).expect(200);
        const existing = getResp.body.content.data.journal || getResp.body.content.data;
        const response = await request(server)
          .patch(`/api/v2/journals/${journalId}`)
          .send({ title: "API Test Journal Updated", archived: existing.archived })
          .expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data), 9);
        assert.equal(content.data.id, journalId);
        assert.equal(content.data.title, "API Test Journal Updated");
        assert.equal(content.data.description, "desc");
        assert.isFalse(content.data.archived);
      });

      it("should respond with the times that it saves", async () => {
        const saved = async () =>
          (await request(server).get(`/api/v2/journals/${journalId}`).expect(200)).body.content.data
            .journal;

        for (const archived of [true, false]) {
          const response = await request(server)
            .patch(`/api/v2/journals/${journalId}`)
            .send({ archived })
            .expect(200);

          assert.deepEqual(await saved(), response.body.content.data);
        }
      });
    });

    describe("A created journal", () => {
      const readAsync = async (id: number) =>
        (await request(server).get(`/api/v2/journals/${id}`).expect(200)).body.content.data[0]
          .journal;

      for (const archived of [true, false, undefined]) {
        it(`should be saved as in the response when archived is ${archived}`, async () => {
          const created = await request(server)
            .post("/api/v2/journals")
            .send({ title: "Created", archived })
            .expect(201);
          validateMiddlewareValues(created);
          const journal = created.body.content.data;
          try {
            assert.equal(journal.archived, archived ?? false);
            assert.equal(journal.archivedAt, archived ? journal.createdAt : null);
            assert.deepEqual(await readAsync(journal.id), journal);
          } finally {
            await request(server).delete(`/api/v2/journals/${journal.id}`).expect(200);
          }
        });
      }

      it("should store an empty description, icon and color like an update does", async () => {
        const empty = { description: "", icon: "", color: "" };
        const stored = { description: null, icon: null, color: null };
        const created = await request(server)
          .post("/api/v2/journals")
          .send({ title: "Empty", ...empty })
          .expect(201);
        const { id } = created.body.content.data;
        try {
          assert.deepInclude(created.body.content.data, stored);
          assert.deepInclude(await readAsync(id), stored);

          const updated = await request(server)
            .patch(`/api/v2/journals/${id}`)
            .send(empty)
            .expect(200);
          assert.deepInclude(updated.body.content.data, stored);
          assert.deepInclude(await readAsync(id), stored);
        } finally {
          await request(server).delete(`/api/v2/journals/${id}`).expect(200);
        }
      });
    });

    describe("The order of journals and entries", () => {
      it("should not change after an edit", async () => {
        const createAsync = async (path: string, body: object): Promise<number> =>
          (await request(server).post(path).send(body).expect(201)).body.content.data.id;
        const journalIds: number[] = [];
        try {
          for (const title of ["First", "Second", "Third"]) {
            journalIds.push(await createAsync("/api/v2/journals", { title }));
          }
          const entriesPath = `/api/v2/journals/${journalIds[2]}/entries`;
          const entryIds: number[] = [];
          for (const content of ["First", "Second", "Third"]) {
            entryIds.push(await createAsync(entriesPath, { content }));
          }

          await request(server)
            .patch(`/api/v2/journals/${journalIds[0]}`)
            .send({ title: "Edited" })
            .expect(200);
          await request(server)
            .patch(`/api/v2/entries/${entryIds[0]}`)
            .send({ content: "Edited" })
            .expect(200);

          const journals = await request(server).get("/api/v2/journals").expect(200);
          assert.deepEqual(
            journals.body.content.data
              .map(({ journal }: { journal: { id: number } }) => journal.id)
              .filter((id: number) => journalIds.includes(id)),
            journalIds,
          );
          const entries = await request(server).get(entriesPath).expect(200);
          assert.deepEqual(
            entries.body.content.data.map(({ entry }: { entry: { id: number } }) => entry.id),
            entryIds,
          );
        } finally {
          for (const id of journalIds) {
            await request(server).delete(`/api/v2/journals/${id}`).expect(200);
          }
        }
      });
    });

    describe("Ids in another notation", () => {
      it("should not change or delete the journal that the id starts with", async () => {
        const created = await request(server)
          .post("/api/v2/journals")
          .send({ title: "Kept" })
          .expect(201);
        const id = created.body.content.data.id;

        await request(server).patch(`/api/v2/journals/${id}e6`).send({ title: "x" }).expect(404);
        await request(server).delete(`/api/v2/journals/${id}e6`).expect(404);

        const saved = await request(server).get(`/api/v2/journals/${id}`).expect(200);
        assert.equal(saved.body.content.data.journal.title, "Kept");
        await request(server).delete(`/api/v2/journals/${id}`).expect(200);
      });
    });

    describe("DELETE", () => {
      it("should return 200 and delete the journal", async () => {
        const deleteResponse = await request(server)
          .delete(`/api/v2/journals/${journalId}`)
          .expect(200);
        validateMiddlewareValues(deleteResponse);
        assert.equal(
          deleteResponse.body.content.data,
          `Journal with ID ${journalId} successfully deleted.`,
        );

        const list = await request(server).get("/api/v2/journals").expect(200);
        validateMiddlewareValues(list);
        const content = list.body["content"];
        const found = content.data.find(
          (j: { id?: number; journal?: { id: number } }) =>
            (j.journal ? j.journal.id : j.id) === journalId,
        );
        assert.isUndefined(found);
      });
    });

    describe("Tags", () => {
      let tagId: number;
      let localJournalId: number;

      it("should create a journal tag and apply it to a journal", async () => {
        const tagResp = await request(server)
          .post("/api/v2/tags/journals")
          .send({ name: "API Journal Tag", color: "#123456" })
          .expect(201);
        validateMiddlewareValues(tagResp);
        assert.lengthOf(Object.keys(tagResp.body.content.data), 3);
        tagId = tagResp.body.content.data.id;
        assert.deepInclude(tagResp.body.content.data, {
          id: tagId,
          name: "API Journal Tag",
          color: "#123456",
        });

        const jResp = await request(server)
          .post("/api/v2/journals")
          .send({ title: "Journal To Tag", archived: false })
          .expect(201);
        validateMiddlewareValues(jResp);
        assert.lengthOf(Object.keys(jResp.body.content.data), 9);
        localJournalId = jResp.body.content.data.id;
        assert.equal(jResp.body.content.data.title, "Journal To Tag");

        const tagAddResponse = await request(server)
          .put(`/api/v2/journals/${localJournalId}/tags`)
          .send({ tagId })
          .expect(200);
        validateMiddlewareValues(tagAddResponse);
        assert.equal(
          tagAddResponse.body.content.data,
          `Tag with ID ${tagId} added to journal with ID ${localJournalId}.`,
        );

        const getResp = await request(server).get(`/api/v2/journals/${localJournalId}`).expect(200);
        validateMiddlewareValues(getResp);
        const journalRow = getResp.body.content.data;
        assert.lengthOf(Object.keys(journalRow), 2);
        assert.lengthOf(Object.keys(journalRow.journal), 9);
        assert.isArray(journalRow.tags);
        const found = journalRow.tags.find((t: { id: number }) => t.id === tagId);
        assert.isObject(found);
        assert.lengthOf(Object.keys(found), 3);
        assert.deepInclude(found, {
          id: tagId,
          name: "API Journal Tag",
          color: "#123456",
        });
      });

      it("should remove the tag from the journal", async () => {
        const deleteResponse = await request(server)
          .delete(`/api/v2/journals/${localJournalId}/tags/${tagId}`)
          .expect(200);
        validateMiddlewareValues(deleteResponse);
        assert.equal(
          deleteResponse.body.content.data,
          `Tag with ID ${tagId} removed from journal with ID ${localJournalId}.`,
        );

        const getResp = await request(server).get(`/api/v2/journals/${localJournalId}`).expect(200);
        validateMiddlewareValues(getResp);
        const journalRow = getResp.body.content.data;
        assert.lengthOf(Object.keys(journalRow), 2);
        assert.lengthOf(Object.keys(journalRow.journal), 9);
        assert.isArray(journalRow.tags);
        const found = journalRow.tags.find((t: { id: number }) => t.id === tagId);
        assert.isUndefined(found);
      });
    });

    describe("Entries", () => {
      let localJournalId: number;
      let localEntryId: number;

      before(async () => {
        const resp = await request(server)
          .post("/api/v2/journals")
          .send({ title: "Journal Router Entries Journal", archived: false })
          .expect(201);
        localJournalId = resp.body.content.data.id;
      });

      describe("POST", () => {
        it("should return 201 and create an entry via journal router", async () => {
          const response = await request(server)
            .post(`/api/v2/journals/${localJournalId}/entries`)
            .send({ content: "Journal Router Entry content", title: "JR Entry" })
            .expect(201);
          validateMiddlewareValues(response);
          const content = response.body.content;
          assert.lengthOf(Object.keys(content.data), 6);
          assert.containsAllKeys(content.data, ["id", "journalId", "content", "createdAt"]);
          assert.equal(content.data.title, "JR Entry");
          assert.equal(content.data.journalId, localJournalId);
          assert.equal(content.data.content, "Journal Router Entry content");
          assert.match(content.data.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
          assert.match(content.data.editedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
          localEntryId = content.data.id;
        });
      });

      describe("POST without a title", () => {
        for (const title of [undefined, null]) {
          it(`should return 201 and the saved entry when the title is ${title}`, async () => {
            const created = await request(server)
              .post(`/api/v2/journals/${localJournalId}/entries`)
              .send({ content: "Untitled", title })
              .expect(201);
            const { id } = created.body["content"].data;
            assert.isNull(created.body["content"].data.title);

            const saved = await request(server).get(`/api/v2/entries/${id}`).expect(200);
            assert.isNull(saved.body["content"].data.entry.title);
            await request(server).delete(`/api/v2/entries/${id}`).expect(200);
          });
        }
      });

      describe("GET", () => {
        it("should return 200 and list entries for the journal via journal router", async () => {
          const response = await request(server)
            .get(`/api/v2/journals/${localJournalId}/entries`)
            .expect(200);
          validateMiddlewareValues(response);
          const content = response.body.content;
          assert.isArray(content.data);
          const found = content.data.find(
            (e: { entry: { id: number } }) => e.entry.id === localEntryId,
          );
          assert.isObject(found);
          assert.lengthOf(Object.keys(found.entry), 6);
          assert.equal(found.entry.journalId, localJournalId);
          assert.equal(found.entry.title, "JR Entry");
          assert.equal(found.entry.content, "Journal Router Entry content");
        });
      });
    });
  });

  describe("Entry Routes", () => {
    let journalId: number;
    let entryId: number;

    before(async () => {
      const resp = await request(server)
        .post("/api/v2/journals")
        .send({ title: "Entries Journal", archived: false })
        .expect(201);
      journalId = resp.body.content.data.id;
    });

    describe("POST", () => {
      it("should return 201 and create an entry", async () => {
        const response = await request(server)
          .post(`/api/v2/journals/${journalId}/entries`)
          .send({ content: "Entry content", title: "Entry Title" })
          .expect(201);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data), 6);
        assert.containsAllKeys(content.data, ["id", "journalId", "content", "createdAt"]);
        assert.equal(content.data.journalId, journalId);
        assert.equal(content.data.title, "Entry Title");
        assert.equal(content.data.content, "Entry content");
        assert.match(content.data.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        assert.match(content.data.editedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        entryId = content.data.id;

        const saved = await request(server).get(`/api/v2/entries/${entryId}`).expect(200);
        assert.deepEqual(saved.body.content.data[0].entry, content.data);
      });
    });

    describe("GET", () => {
      it("should return 200 and list entries for a journal", async () => {
        const response = await request(server)
          .get(`/api/v2/journals/${journalId}/entries`)
          .expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.isArray(content.data);
        const found = content.data.find((e: { entry: { id: number } }) => e.entry.id === entryId);
        assert.isObject(found);
        assert.lengthOf(Object.keys(found.entry), 6);
        assert.equal(found.entry.journalId, journalId);
        assert.equal(found.entry.title, "Entry Title");
        assert.equal(found.entry.content, "Entry content");
      });

      it("should return 200 and list entries for a journal (no content in response)", async () => {
        const response = await request(server)
          .get(`/api/v2/journals/${journalId}/entries?withContent=false`)
          .expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.isArray(content.data);
        const found = content.data.find((e: { entry: { id: number } }) => e.entry.id === entryId);
        assert.isObject(found);
        assert.lengthOf(Object.keys(found.entry), 5);
        assert.equal(found.entry.journalId, journalId);
        assert.equal(found.entry.title, "Entry Title");
        assert.isUndefined(found.entry.content);
      });

      it("should return 200 and a single entry by id", async () => {
        const response = await request(server).get(`/api/v2/entries/${entryId}`).expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data.entry), 6);
        assert.equal(content.data.entry.id, entryId);
        assert.equal(content.data.entry.journalId, journalId);
        assert.equal(content.data.entry.title, "Entry Title");
        assert.equal(content.data.entry.content, "Entry content");
      });

      it("should return 200 and a single entry by id (no content property with response)", async () => {
        const response = await request(server)
          .get(`/api/v2/entries/${entryId}?withContent=false`)
          .expect(200);
        validateMiddlewareValues(response);
        const content = response.body["content"];
        assert.lengthOf(Object.keys(content.data.entry), 5);
        assert.equal(content.data.entry.id, entryId);
        assert.equal(content.data.entry.journalId, journalId);
        assert.equal(content.data.entry.title, "Entry Title");
        assert.isUndefined(content.data.entry.content);
      });

      describe("PATCH", () => {
        it("should return 200 and update the entry", async () => {
          const response = await request(server)
            .patch(`/api/v2/entries/${entryId}`)
            .send({ text: true, content: "Updated content", title: "Updated Title" })
            .expect(200);
          validateMiddlewareValues(response);
          const content = response.body["content"];
          assert.lengthOf(Object.keys(content.data), 6);
          assert.equal(content.data.id, entryId);
          assert.equal(content.data.journalId, journalId);
          assert.equal(content.data.title, "Updated Title");
          assert.equal(content.data.content, "Updated content");

          const saved = await request(server).get(`/api/v2/entries/${entryId}`).expect(200);
          assert.deepEqual(saved.body.content.data.entry, content.data);
        });

        it("should return 400 for empty content, and keep the saved content", async () => {
          const path = `/api/v2/entries/${entryId}`;
          const before = await request(server).get(path).expect(200);
          const response = await request(server).patch(path).send({ content: "" }).expect(400);
          validateMiddlewareValues(response);
          assert.deepEqual(response.body.error.details, ["content must not be empty"]);

          const after = await request(server).get(path).expect(200);
          assert.deepEqual(after.body.content.data, before.body.content.data);
        });

        it("should load an entry saved without content, and allow changing it", async () => {
          const knex = app.get(DI_KEYS.KnexConnection) as Knex;
          const [{ id }] = await knex("journal_entries")
            .insert({ journal_id: journalId, title: "Empty", content: "" })
            .returning("id");
          const path = `/api/v2/entries/${id}`;
          try {
            const loaded = await request(server).get(path).expect(200);
            assert.equal(loaded.body.content.data[0].entry.content, "");

            const renamed = await request(server).patch(path).send({ title: "Titled" }).expect(200);
            assert.deepInclude(renamed.body.content.data, { title: "Titled", content: "" });
            const filled = await request(server).patch(path).send({ content: "Text" }).expect(200);
            assert.equal(filled.body.content.data.content, "Text");
          } finally {
            await request(server).delete(path).expect(200);
          }
        });
      });

      describe("DELETE", () => {
        it("should return 200 and delete the entry", async () => {
          const deleteResponse = await request(server)
            .delete(`/api/v2/entries/${entryId}`)
            .expect(200);
          validateMiddlewareValues(deleteResponse);
          assert.equal(
            deleteResponse.body.content.data,
            `Journal Entry with ID ${entryId} successfully deleted.`,
          );

          const resp = await request(server)
            .get(`/api/v2/journals/${journalId}/entries`)
            .expect(200);
          validateMiddlewareValues(resp);
          const content = resp.body["content"];
          const found = content.data.find((e: { id: number }) => e.id === entryId);
          assert.isUndefined(found);
        });
      });

      describe("Tags", () => {
        let localEntryId: number;
        let entryTagId: number;

        it("should create an entry tag and apply it to an entry", async () => {
          const tagResp = await request(server)
            .post("/api/v2/tags/entries")
            .send({ name: "API Entry Tag", color: "#654321" })
            .expect(201);
          validateMiddlewareValues(tagResp);
          assert.lengthOf(Object.keys(tagResp.body.content.data), 3);
          entryTagId = tagResp.body.content.data.id;
          assert.deepInclude(tagResp.body.content.data, {
            id: entryTagId,
            name: "API Entry Tag",
            color: "#654321",
          });

          const eResp = await request(server)
            .post(`/api/v2/journals/${journalId}/entries`)
            .send({ content: "Entry to Tag", title: "Tagged Entry" })
            .expect(201);
          validateMiddlewareValues(eResp);
          assert.lengthOf(Object.keys(eResp.body.content.data), 6);
          localEntryId = eResp.body.content.data.id;
          assert.equal(eResp.body.content.data.title, "Tagged Entry");
          assert.equal(eResp.body.content.data.content, "Entry to Tag");

          const tagAddResponse = await request(server)
            .put(`/api/v2/entries/${localEntryId}/tags`)
            .send({ tagId: entryTagId })
            .expect(200);
          validateMiddlewareValues(tagAddResponse);
          assert.equal(
            tagAddResponse.body.content.data,
            `Tag with ID ${entryTagId} successfully added to Journal Entry with ID ${localEntryId}.`,
          );

          const getResp = await request(server).get(`/api/v2/entries/${localEntryId}`).expect(200);
          validateMiddlewareValues(getResp);
          const row = getResp.body.content.data;
          assert.lengthOf(Object.keys(row.entry), 6);
          assert.isArray(row.tags);
          const found = row.tags.find((t: { id: number }) => t.id === entryTagId);
          assert.isObject(found);
          assert.lengthOf(Object.keys(found), 3);
          assert.deepInclude(found, {
            id: entryTagId,
            name: "API Entry Tag",
            color: "#654321",
          });
        });

        it("should remove the tag from the entry", async () => {
          const deleteResponse = await request(server)
            .delete(`/api/v2/entries/${localEntryId}/tags/${entryTagId}`)
            .expect(200);
          validateMiddlewareValues(deleteResponse);
          assert.equal(
            deleteResponse.body.content.data,
            `Tag with ID ${entryTagId} successfully removed from Journal Entry with ID ${localEntryId}.`,
          );

          const getResp = await request(server).get(`/api/v2/entries/${localEntryId}`).expect(200);
          validateMiddlewareValues(getResp);
          const row = getResp.body.content.data;
          assert.lengthOf(Object.keys(row.entry), 6);
          assert.isArray(row.tags);
          const found = row.tags.find((t: { id: number }) => t.id === entryTagId);
          assert.isUndefined(found);
        });
      });
    });
  });
});
