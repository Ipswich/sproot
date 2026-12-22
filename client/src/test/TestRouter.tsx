import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import { createContext, type ReactNode, useContext, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { ROOT_ROUTE_ID } from "../session/useSession";
import { AUTHENTICATION_OFF } from "./sessions";

const PageContent = createContext<ReactNode>(null);

function Page() {
  return useContext(PageContent);
}

interface TestRouterProps {
  children: ReactNode;
  session?: IAuthenticationSession | undefined;
}

/** A router that shows its children at every address and supports the hooks that need a data router. */
export function TestRouter({
  children,
  session = AUTHENTICATION_OFF,
}: TestRouterProps) {
  const [router] = useState(() =>
    createMemoryRouter(
      [
        {
          id: ROOT_ROUTE_ID,
          path: "*",
          element: <Page />,
          loader: () => ({ session }),
        },
      ],
      { hydrationData: { loaderData: { [ROOT_ROUTE_ID]: { session } } } },
    ),
  );

  return (
    <PageContent value={children}>
      <RouterProvider router={router} />
    </PageContent>
  );
}
