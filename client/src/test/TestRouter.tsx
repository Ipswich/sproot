import { createContext, type ReactNode, useContext, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

const PageContent = createContext<ReactNode>(null);

function Page() {
  return useContext(PageContent);
}

/** A router that shows its children at every address and supports the hooks that need a data router. */
export function TestRouter({ children }: { children: ReactNode }) {
  const [router] = useState(() =>
    createMemoryRouter([{ path: "*", element: <Page /> }]),
  );

  return (
    <PageContent value={children}>
      <RouterProvider router={router} />
    </PageContent>
  );
}
