import type { HttpRequest } from "@/core/http/HttpClient";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { SearchScreen } from "./SearchScreen";
const mockRequest = jest.fn<Promise<unknown>, [HttpRequest]>();
let mockSession = { status: "signedIn", session: { role: "admin", name: "Ana" } };

jest.mock("@/main/container", () => {
  const http = { request: (req: unknown) => mockRequest(req as never) };
  return {
    container: {
      sessionManager: { subscribe: () => () => undefined, getState: () => mockSession },
      search: new (jest.requireActual(
        "@/modules/search/infra/HttpSearchRepository",
      ).HttpSearchRepository)(http),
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

describe("SearchScreen (integração)", () => {
  it("INT-5.1 aceita e exibe pedido cancelado nos resultados", async () => {
    mockRequest.mockResolvedValue({
      orders: [{ id: 5, status: "canceled", amount: "50", clientName: "Maria" }],
      clients: [],
      deliverymen: [],
    });
    await renderScreen(<SearchScreen />);

    await fireEvent.changeText(screen.getByLabelText(/Nº do pedido/), "maria");

    expect(await screen.findByText("#5 · Maria")).toBeTruthy();
    expect(screen.getByText("Cancelado")).toBeTruthy();
    expect(mockRequest.mock.lastCall?.[0]).toMatchObject({
      path: "/search",
      query: { q: "maria" },
    });
  });
});
