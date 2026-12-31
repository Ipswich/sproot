import { Alert } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import {
  getConditionsAsync,
  getOutputActionsByAutomationIdAsync,
} from "../../requests/automations";
import { outputsQuery } from "../../requests/outputs";
import { actsOnOwnPower } from "./ownPower";

export default function OwnPowerAlert({
  automationId,
}: {
  automationId: number;
}) {
  const { data: conditions } = useQuery({
    queryKey: ["conditions", automationId],
    queryFn: () => getConditionsAsync(automationId),
  });
  const { data: actions } = useQuery({
    queryKey: ["outputActions", automationId],
    queryFn: () => getOutputActionsByAutomationIdAsync(automationId),
  });
  const { data: outputs } = useQuery(outputsQuery);

  if (!conditions || !actions || !outputs) {
    return null;
  }
  const { allOf, anyOf, oneOf } = conditions.output;
  return actsOnOwnPower([...allOf, ...anyOf, ...oneOf], actions, outputs) ? (
    <Alert
      color="yellow"
      variant="light"
      title="Power condition and action on the same output"
    />
  ) : null;
}
