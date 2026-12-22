import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MantineProvider } from "@mantine/core";
import { render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { testOutput } from "../../../../test/outputs";
import StatesChartContainer from "../StatesChartContainer";

vi.mock("../StatesChart", () => ({ default: () => null }));

it("uses the outputs that another page already loaded", async () => {
  const { requests } = stubApi({ "GET /outputs": {} });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(["outputs"], {
    "4": testOutput({ id: 4, name: "Pump" }),
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <StatesChartContainer
          chartInterval="24"
          toggledDeviceZones={[]}
          aggregate="avg"
          downsampleSelection="auto"
        />
      </QueryClientProvider>
    </MantineProvider>,
  );

  await waitFor(() =>
    expect(requests.map(({ path }) => path)).toContain("/outputs/4/data"),
  );
});
