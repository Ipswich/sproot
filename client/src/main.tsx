import "./index.css";

import ReactDOM from "react-dom/client";
import {
  createBrowserRouter,
  RouterProvider,
  redirect,
  LoaderFunctionArgs,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import Root from "./routes/Root";
import ErrorPage from "./error_pages/ErrorPage";

import { loginLoader, rootLoader } from "./routes/utility/Loaders";
import { LOGIN_PATH } from "./session/loginRedirect";
import { ROOT_ROUTE_ID } from "./session/useSession";

import HomeRouter from "./routes/HomeRouter";
import LiveView from "./routes/live-view/LiveView";
import SensorData from "./routes/sensor-data/SensorData";
import OutputStates from "./routes/output-states/OutputStates";
import OutputPower from "./routes/output-power/OutputPower";
import Automations from "./routes/automations/Automations";
import Journals from "./routes/journals/Journals";
import JournalEntries from "./routes/journals/entries/JournalEntries";
import JournalEntryView from "./routes/journals/entries/JournalEntryView";
import OutputSettings from "./routes/settings/outputs/OutputSettings";
import SensorSettings from "./routes/settings/sensors/SensorSettings";
import SubcontrollerSettings from "./routes/settings/subcontrollers/SubcontrollerSettings";
import SystemSettings from "./routes/settings/system/SystemSettings";
import UserSettings from "./routes/settings/users/UserSettings";
import Login from "./routes/login/Login";
import NotificationSettings from "./routes/settings/notifications/NotificationSettings";
import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";
import { startTelemetryIfEnabledAsync } from "./telemetry/TelemetryConfig";

// Before the router is created, because it starts the route loaders' requests straight away.
await startTelemetryIfEnabledAsync();

const queryClient = new QueryClient();

// function RouteHydrateFallback() {
//   return (
//     <div
//       style={{
//         minHeight: 240,
//         display: "flex",
//         alignItems: "center",
//         justifyContent: "center",
//       }}
//     >
//       <div
//         aria-label="Loading"
//         style={{ display: "flex", alignItems: "center", gap: 6 }}
//       >
//         <span
//           style={{
//             width: 8,
//             height: 20,
//             borderRadius: 999,
//             background: "#0f766e",
//             opacity: 0.45,
//             animation: "copilot-bars 0.8s ease-in-out infinite",
//           }}
//         />
//         <span
//           style={{
//             width: 8,
//             height: 28,
//             borderRadius: 999,
//             background: "#0f766e",
//             opacity: 0.75,
//             animation: "copilot-bars 0.8s ease-in-out 0.12s infinite",
//           }}
//         />
//         <span
//           style={{
//             width: 8,
//             height: 20,
//             borderRadius: 999,
//             background: "#0f766e",
//             opacity: 0.45,
//             animation: "copilot-bars 0.8s ease-in-out 0.24s infinite",
//           }}
//         />
//         <style>
//           {`@keyframes copilot-bars { 0%, 100% { transform: scaleY(0.7); opacity: 0.4; } 50% { transform: scaleY(1); opacity: 1; } }`}
//         </style>
//       </div>
//     </div>
//   );
// }

// Create loader functions with fallback logic
const liveViewLoader = async () => {
  const { cameraSettings } = await rootLoader();
  const enabledCameras = cameraSettings.filter((camera) => camera.enabled);
  if (enabledCameras.length === 0) {
    return redirect("/sensor-data/temperature");
  }
  return { cameraSettings: enabledCameras as SDBCameraSettings[] };
};

const sensorDataPageLoader = async ({ params }: LoaderFunctionArgs) => {
  const readingType = params["readingType"] || "";
  const { readingTypes } = await rootLoader();
  const availableReadingTypes = Object.keys(readingTypes || {});

  // No reading types available, redirect to outputs
  if (availableReadingTypes.length === 0) {
    return redirect("/output-states");
  }

  // If the reading type is not available, redirect to the first available reading type
  if (!availableReadingTypes.includes(readingType)) {
    return redirect("/sensor-data/" + availableReadingTypes[0]);
  }

  return readingType;
};

const outputStatesLoader = async () => {
  const { outputs } = await rootLoader();
  if (Object.keys(outputs || {}).length === 0) {
    // No outputs available, redirect to settings
    return redirect("/settings/sensors");
  }

  return { outputs };
};

const outputPowerLoader = async () => {
  const { outputs } = await rootLoader();
  return Object.values(outputs).some(({ power }) => power)
    ? null
    : redirect("/output-states");
};

const router = createBrowserRouter([
  {
    path: LOGIN_PATH,
    element: <Login />,
    errorElement: <ErrorPage />,
    loader: loginLoader,
  },
  {
    id: ROOT_ROUTE_ID,
    path: "/",
    element: <Root />,
    errorElement: <ErrorPage />,
    loader: rootLoader,
    children: [
      {
        path: "/",
        element: <HomeRouter />,
        loader: rootLoader,
      },
      {
        path: "/live-view",
        loader: liveViewLoader,
        element: <LiveView />,
      },
      {
        path: "/sensor-data/:readingType",
        element: <SensorData />,
        loader: sensorDataPageLoader,
      },
      {
        path: "/output-states",
        element: <OutputStates />,
        loader: outputStatesLoader,
      },
      {
        path: "/output-power",
        element: <OutputPower />,
        loader: outputPowerLoader,
      },
      {
        path: "/automations",
        element: <Automations />,
      },
      {
        path: "/journals",
        element: <Journals />,
      },
      {
        path: "/journals/:journalId",
        element: <JournalEntries />,
      },
      {
        path: "/journals/:journalId/entries/:entryId",
        element: <JournalEntryView />,
      },
      {
        path: "/settings/outputs",
        element: <OutputSettings />,
      },
      {
        path: "/settings/sensors",
        element: <SensorSettings />,
      },
      {
        path: "/settings/subcontrollers",
        element: <SubcontrollerSettings />,
      },
      {
        path: "/settings/notifications",
        element: <NotificationSettings />,
      },
      {
        path: "/settings/users",
        element: <UserSettings />,
      },
      {
        path: "/settings/system",
        element: <SystemSettings />,
      },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
