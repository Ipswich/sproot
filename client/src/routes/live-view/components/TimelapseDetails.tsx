import { Button, Card, Group, Stack, Text } from "@mantine/core";
import { downloadTimelapseArchive } from "@sproot/sproot-client/src/requests/requests_v2";
import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";
import dayjs from "dayjs";
import { useState } from "react";
import PopoverDatePickerInput from "../../../components/PopoverDatePickerInput";

const API_DATE_FORMAT = "YYYY-MM-DD";

export default function TimelapseDetails({
  camera,
}: {
  camera: SDBCameraSettings;
}) {
  const [dateRange, setDateRange] = useState<[Date | null, Date | null]>([
    null,
    null,
  ]);
  const [error, setError] = useState<string | null>(null);

  if (!camera.timelapseEnabled) {
    return null;
  }

  const [from, to] = dateRange;
  return (
    <Card withBorder shadow="sm" radius="md">
      <Card.Section inheritPadding py="sm">
        <Group justify="center">
          <Text fw={500}>{camera.name} Timelapse Archive</Text>
        </Group>
      </Card.Section>
      <Card.Section mx="xs" mb="xs">
        <Stack>
          <PopoverDatePickerInput
            label="Dates"
            placeholder="All images"
            value={dateRange}
            onChange={setDateRange}
            allowSingleDateInRange
            clearable
          />
          <Button
            variant="light"
            onClick={() => {
              setError(null);
              downloadTimelapseArchive(
                camera.id,
                {
                  ...(from && { from: dayjs(from).format(API_DATE_FORMAT) }),
                  ...(to && { to: dayjs(to).format(API_DATE_FORMAT) }),
                },
                setError,
              );
            }}
          >
            Download
          </Button>
          {error && (
            <Text c="red" size="sm" role="alert">
              {error}
            </Text>
          )}
        </Stack>
      </Card.Section>
    </Card>
  );
}
