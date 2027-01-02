type SDBJournalEntry = {
  id: number;
  journalId: number;
  title: string | null;
  content: string | undefined;
  createdAt: Date;
  editedAt: Date;
};

export type { SDBJournalEntry };
