import { JournalEntryTag } from "../JournalEntryTag";
import { IEntryTagsRepository } from "../../database/repositories/journals/tags/IEntryTagsRepository";

export default class EntryTagManager {
  #entriesRepository: IEntryTagsRepository;
  constructor(entriesRepository: IEntryTagsRepository) {
    this.#entriesRepository = entriesRepository;
  }

  getTagsAsync(): Promise<JournalEntryTag[]> {
    return this.#entriesRepository.getTagsAsync();
  }

  createTagAsync(name: string, color: string | null = null): Promise<number> {
    return this.#entriesRepository.addTagAsync(name, color);
  }

  updateTagAsync(tag: JournalEntryTag): Promise<void> {
    return this.#entriesRepository.updateTagAsync(tag);
  }

  deleteTagAsync(id: number): Promise<void> {
    return this.#entriesRepository.deleteTagAsync(id);
  }
}
