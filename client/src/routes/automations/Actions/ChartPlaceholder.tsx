import { Center, Text } from "@mantine/core";

/** Keeps the place of a chart that cannot be drawn yet, so that the fields below it stay put. */
export default function ChartPlaceholder() {
  return (
    <Center h={240}>
      <Text size="sm" c="dimmed">
        Complete the fields below to see the curve.
      </Text>
    </Center>
  );
}
