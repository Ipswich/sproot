import { Accordion, Group, Loader, Modal, Stack } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { pingAsync } from "../../../requests/system";
import ApplicationSettingsAccordionItem from "./ApplicationSettingsAccordionItem";
import BackupsAccordionItem from "./BackupsAccordionItem";
import CameraSettingsAccordionItem from "./CameraSettingsAccordionItem";
import RestartButton from "./RestartButton";
import StatusAccordionItem from "./StatusAccordionItem";
import { useHasRole } from "../../../session/useSession";

export default function SystemSettings() {
  const isAdmin = useHasRole("admin");
  const queryClient = useQueryClient();
  const { data: isOnline = true, refetch } = useQuery({
    queryKey: ["ping"],
    queryFn: () => pingAsync(),
    refetchInterval: 2000,
  });

  useEffect(() => {
    if (!isOnline) {
      return () => {
        void queryClient.invalidateQueries({
          predicate: ({ queryKey }) => queryKey[0] !== "ping",
        });
      };
    }
    return undefined;
  }, [isOnline, queryClient]);

  return (
    <Stack align="center">
      <Modal
        overlayProps={{ backgroundOpacity: 0.55, blur: 3 }}
        centered
        size="xs"
        opened={!isOnline}
        onClose={() => refetch()}
        withCloseButton={false}
      >
        <Stack justify="center" style={{ textAlign: "center" }}>
          <h2>Server is offline</h2>
          {/* <br/> */}
          <Group justify="center">
            <Loader color="teal" type="bars" />
          </Group>
          <h5>(This will disappear when we're back!) </h5>
        </Stack>
      </Modal>
      <Accordion w="100%">
        {/* Unmounted while offline, since a log stream that the gateway refused does not reconnect by itself. */}
        {isOnline ? <StatusAccordionItem /> : null}
        {isAdmin ? (
          <>
            <ApplicationSettingsAccordionItem />
            <CameraSettingsAccordionItem />
            <BackupsAccordionItem />
          </>
        ) : null}
      </Accordion>
      {isAdmin ? <RestartButton /> : null}
    </Stack>
  );
}
