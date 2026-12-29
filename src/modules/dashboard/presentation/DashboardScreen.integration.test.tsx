import type { HttpRequest } from "@/core/http/HttpClient";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { DashboardScreen } from "./DashboardScreen";
const mockRequest = jest.fn<Promise<unknown>, [HttpRequest]>();
let mockSession = { status: "signedIn", session: { role: "admin", name: "Ana" } };

jest.mock("@/main/container", () => {
  const http = { request: (req: unknown) => mockRequest(req as never) };
  return {
    container: {
      sessionManager: { subscribe: () => () => undefined, getState: () => mockSession },
      overview: new (jest.requireActual(
        "@/modules/dashboard/infra/HttpOverviewRepository",
      ).HttpOverviewRepository)(http),
      reports: new (jest.requireActual(
        "@/modules/reports/infra/HttpReportsRepository",
      ).HttpReportsRepository)(http),
    },
  };
});

jest.mock(
  "react-native-safe-area-context",
  () => jest.requireActual("react-native-safe-area-context/jest/mock").default,
);

const signInAs = (role: string) => {
  mockSession = { status: "signedIn", session: { role, name: "Ana" } };
};

let client: QueryClient;

const renderScreen = (ui: ReactElement) =>
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  mockRequest.mockReset();
  signInAs("admin");
});

afterEach(() => client.clear());

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));

describe("DashboardScreen (integração)", () => {
  it("INT-5.2 aceita e exibe pedido cancelado nas últimas entregas", async () => {
    mockRequest.mockImplementation(async (req) => {
      if (req.path === "/dashboard/overview") {
        return {
          metrics: { clients: 1, deliverymen: 1, activeDeliveries: 0, deliveredRevenue: 0 },
          latestDeliveries: [
            {
              id: 5,
              status: "canceled",
              amount: 50,
              clientName: "Maria",
              deliverymanName: "Carlos",
            },
          ],
        };
      }
      if (req.path === "/dashboard/performance") {
        return { days: [], totalOrders: 0 };
      }
      return { items: [], page: 1, totalPages: 1, totalDeliveries: 0 };
    });
    await renderScreen(<DashboardScreen />);

    expect(await screen.findByText(/Maria/)).toBeTruthy();
    expect(screen.getByText("Cancelado")).toBeTruthy();
  });
});
