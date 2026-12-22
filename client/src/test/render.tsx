import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { TestRouter } from "./TestRouter";

/** Renders a component inside the providers the app gives it, with a query cache of its own and no retries. */
export function renderWithProviders(element: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(element, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <MantineProvider env="test" theme={{ respectReducedMotion: true }}>
          <TestRouter>{children}</TestRouter>
        </MantineProvider>
      </QueryClientProvider>
    ),
  });
}
