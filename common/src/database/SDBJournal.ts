type SDBJournal = {
  id: number;
  title: string;
  description: string | null;
  archived: boolean;
  icon: string | null;
  color: string | null;
  createdAt: Date;
  editedAt: Date;
  archivedAt: Date | null;
};

export type { SDBJournal };
