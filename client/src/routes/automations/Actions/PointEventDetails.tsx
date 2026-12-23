import { Group, Stack, Text } from "@mantine/core";
import { useState } from "react";
import Reveal from "../../../components/Reveal";
import OffsetInput from "./OffsetInput";
import useIsPhone from "./useIsPhone";

interface PointEventDetailsProps {
  /** When the point's event is today, or null for a point at a clock time. */
  event: { text: string; isSkipped: boolean } | null | undefined;
  offsetMinutes: number | "";
  onOffsetChange: (offsetMinutes: number | "") => void;
  offsetError: string | null | undefined;
}

/** The line under a point that follows an event. On phones it holds the point's offset as well. */
export default function PointEventDetails({
  event,
  offsetMinutes,
  onOffsetChange,
  offsetError,
}: PointEventDetailsProps) {
  const isPhone = useIsPhone();
  const [lastEvent, setLastEvent] = useState(event);
  if (
    event != null &&
    (event.text !== lastEvent?.text || event.isSkipped !== lastEvent.isSkipped)
  ) {
    setLastEvent(event);
  }

  const today = lastEvent ? (
    <Text size="xs" c={lastEvent.isSkipped ? "orange" : "dimmed"}>
      {lastEvent.text}
    </Text>
  ) : null;

  return (
    <Reveal expanded={event != null} pt={isPhone ? "xs" : "4px"}>
      {isPhone ? (
        <Group gap="xs" align="flex-start" wrap="nowrap">
          <OffsetInput
            offsetMinutes={offsetMinutes}
            onChange={onOffsetChange}
            error={offsetError}
          />
          <Stack justify="center" h={36} mt={25} flex="1 1 90px">
            {today}
          </Stack>
        </Group>
      ) : (
        today
      )}
    </Reveal>
  );
}
