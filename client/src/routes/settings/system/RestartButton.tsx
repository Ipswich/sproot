import { Button, rem } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useMutation } from "@tanstack/react-query";
import ConfirmModal from "../../../components/ConfirmModal";
import { powerOffAsync } from "../../../requests/system";

export default function RestartButton() {
  const [opened, confirmation] = useDisclosure(false);
  const restart = useMutation({ mutationFn: () => powerOffAsync() });

  return (
    <>
      <Button
        variant="light"
        size="xl"
        w={rem(300)}
        onClick={confirmation.open}
      >
        Restart
      </Button>
      <ConfirmModal
        title="Restart System?"
        errorTitle="Could not restart"
        opened={opened}
        mutation={restart}
        onClose={confirmation.close}
      />
    </>
  );
}
