import { Journal } from "../../../journals/Journal";
import { IEntriesRepository } from "./entries/IEntriesRepository";
import { IJournalTagsRepository } from "./tags/IJournalTagsRepository";

export interface IJournalRepository {
  getAllAsync(): Promise<Journal[]>;
  getByIdAsync(id: number): Promise<Journal[]>;
  addAsync(
    title: string,
    description: string | null,
    icon: string | null,
    color: string | null,
    startDate?: Date | null,
    archived?: boolean,
  ): Promise<number>;
  updateAsync(journal: Journal): Promise<void>;
  deleteAsync(id: number): Promise<void>;

  entries: IEntriesRepository;
  tags: IJournalTagsRepository;
}
