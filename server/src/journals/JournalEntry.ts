export type JournalEntry = {
  id: number;
  journalId: number;
  title: string | null;
  content: string | undefined;
  createdAt: Date;
  editedAt: Date;
};
