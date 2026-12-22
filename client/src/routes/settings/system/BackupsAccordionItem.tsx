import {
  Button,
  FileInput,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconDatabaseExport } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import ConfirmModal from "../../../components/ConfirmModal";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import {
  createBackupAsync,
  downloadBackup,
  getBackupCreationStatusAsync,
  getBackupsListAsync,
  uploadAndRestoreBackupAsync,
} from "../../../requests/system";
import SettingsAccordionItem from "./SettingsAccordionItem";

const LIST_KEY = ["backupsList"];
const CREATION_STATUS_KEY = ["backupCreationStatus"];

export default function BackupsAccordionItem() {
  return (
    <SettingsAccordionItem
      value="backups"
      title="Backups"
      icon={<IconDatabaseExport />}
    >
      <Group justify="center">
        <Paper radius="sm" withBorder p="sm" w="90%" mt="md">
          <Stack justify="space-evenly">
            <DownloadBackup />
            <CreateBackup />
            <RestoreBackup />
          </Stack>
        </Paper>
      </Group>
    </SettingsAccordionItem>
  );
}

function DownloadBackup() {
  const [selected, setSelected] = useState<string | null>(null);
  const backupsQuery = useQuery({
    queryKey: LIST_KEY,
    queryFn: () => getBackupsListAsync(),
  });
  const backups = backupsQuery.data ?? [];

  return (
    <>
      {backupsQuery.isLoading ? <PageLoadingOverlay /> : null}
      <RequestErrorAlert
        title="Could not load the backups"
        error={backupsQuery.error}
      />
      <ScrollArea.Autosize mah={240}>
        {backups.length > 0 ? (
          <Table verticalSpacing="sm" fz="0.9rem" highlightOnHover>
            <Table.Tbody>
              {backups.map((name) => (
                <Table.Tr
                  key={name}
                  onClick={() => setSelected(name)}
                  style={{
                    cursor: "pointer",
                    background:
                      selected === name ? "rgba(34,139,230,0.08)" : undefined,
                  }}
                >
                  <Table.Td p={8} ta="center" title={name}>
                    <Text size="sm" truncate>
                      {name}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : backupsQuery.isSuccess ? (
          <Text size="sm">No backups found.</Text>
        ) : null}
      </ScrollArea.Autosize>
      <Button
        variant="light"
        disabled={!selected}
        mt="md"
        onClick={() => selected && downloadBackup(selected)}
      >
        Download
      </Button>
    </>
  );
}

function CreateBackup() {
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    queryKey: CREATION_STATUS_KEY,
    queryFn: () => getBackupCreationStatusAsync(),
    refetchInterval: ({ state }) =>
      state.data?.isGeneratingBackup ? 2000 : false,
  });
  const isGenerating = statusQuery.data?.isGeneratingBackup === true;
  const create = useMutation({
    mutationFn: () => createBackupAsync(),
    onSuccess: () =>
      Promise.all(
        [CREATION_STATUS_KEY, LIST_KEY].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });

  useEffect(() => {
    if (!isGenerating) {
      return undefined;
    }
    return () => {
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    };
  }, [isGenerating, queryClient]);

  return (
    <>
      <Button
        variant="light"
        color="green"
        loading={isGenerating || create.isPending}
        onClick={() => create.mutate()}
      >
        Create
      </Button>
      <RequestErrorAlert
        title="Could not create a backup"
        error={create.error}
      />
    </>
  );
}

function RestoreBackup() {
  const [file, setFile] = useState<File | null>(null);
  const [opened, confirmation] = useDisclosure(false);
  const restore = useMutation({
    mutationFn: async () => {
      if (file) {
        await uploadAndRestoreBackupAsync(file);
      }
    },
    onSuccess: () => setFile(null),
  });

  return (
    <>
      <ConfirmModal
        title="Restore from backup?"
        errorTitle="Could not restore the backup"
        opened={opened}
        mutation={restore}
        onClose={confirmation.close}
      >
        <Text size="sm">
          This replaces all of Sproot&apos;s data, including its users and their
          passwords. Users deleted since the backup can log in again, and
          passwords changed since then go back to the old ones.
        </Text>
      </ConfirmModal>
      <FileInput
        placeholder="Select restore file"
        label="Restore"
        value={file}
        onChange={setFile}
        clearable
      />
      <Button color="grape" disabled={!file} onClick={confirmation.open}>
        Upload
      </Button>
    </>
  );
}
