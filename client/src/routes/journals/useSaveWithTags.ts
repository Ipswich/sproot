import type { JournalTag } from "@sproot/common/api/v2/Schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  JOURNALS_KEY,
  setTagsAsync,
  type TagKind,
} from "../../requests/journals";

interface SaveWithTagsOptions<Values> {
  kind: TagKind;
  /** The ID of what is edited, or undefined to create something. */
  id: number | undefined;
  tags: JournalTag[];
  saveAsync: (id: number | undefined, values: Values) => Promise<number>;
}

/**
 * Saves a journal or an entry, and then its tags. When only the tags fail, saving again updates what was created
 * instead of creating another one.
 */
export function useSaveWithTags<Values>({
  kind,
  id,
  tags,
  saveAsync,
}: SaveWithTagsOptions<Values>) {
  const queryClient = useQueryClient();
  const [createdId, setCreatedId] = useState<number>();

  return useMutation({
    mutationFn: async ({
      values,
      tagIds,
    }: {
      values: Values;
      tagIds: number[];
    }) => {
      const savedId = await saveAsync(id ?? createdId, values);
      setCreatedId(savedId);
      await setTagsAsync(
        kind,
        savedId,
        tags.map((tag) => tag.id),
        tagIds,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: JOURNALS_KEY }),
  });
}
