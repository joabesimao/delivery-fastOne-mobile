import type { HttpRequest } from "@/core/http/HttpClient";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { formatCurrency } from "@/shared/format";
import { DeliveriesReportScreen } from "./DeliveriesReportScreen";
const mockRequest = jest.fn<Promise<unknown>, [HttpRequest]>();
let mockSession = { status: "signedIn", session: { role: "admin", name: "Ana" } };

jest.mock("@/main/container", () => {
  const http = { request: (req: unknown) => mockRequest(req as never) };
  return {
    container: {
      sessionManager: { subscribe: () => () => undefined, getState: () => mockSession },
      deliveries: new (jest.requireActual(
        "@/modules/deliveries/infra/HttpDeliveryRepository",
      ).HttpDeliveryRepository)(http),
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

const mockShareCsv = jest.fn<Promise<void>, [string, string]>();
jest.mock("@/shared/exporters", () => ({
  ...jest.requireActual("@/shared/exporters"),
  shareCsv: (name: string, csv: string) => mockShareCsv(name, csv),
}));

const order = (id: number, status: string, over: Record<string, unknown> = {}) => ({
  id,
  quantity: "2",
  amount: 50,
  data: new Date(Date.now() - 3_600_000).toISOString(),
  finishedAt: null,
  status,
  deliveryman: { id: 7, name: "Carlos", lastName: "Lima", phone: "61988887777" },
  Register: {
    client: { name: `Cliente ${id}`, phone: "61999990000" },
    address: { street: "Rua A", numberHouse: 10, neighborhood: "Centro", city: "Brasília" },
  },
  ...over,
});

const stat = (label: string) => within(screen.getByText(label).parent!);

describe("DeliveriesReportScreen (integração)", () => {
  it("INT-6.1 exclui cancelados dos totais e os mantém no CSV", async () => {
    mockRequest.mockResolvedValue([
      order(1, "finished"),
      order(2, "actived"),
      order(3, "canceled", { amount: 900 }),
    ]);
    mockShareCsv.mockResolvedValue();
    await renderScreen(<DeliveriesReportScreen />);

    await screen.findByText("Total de pedidos");
    expect(stat("Total de pedidos").getByText("2")).toBeTruthy();
    expect(stat("Entregues").getByText("1")).toBeTruthy();
    expect(stat("Receita total").getByText(formatCurrency(50))).toBeTruthy();
    expect(stat("Ticket médio").getByText(formatCurrency(50))).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Exportar CSV" }));
    await waitFor(() => expect(mockShareCsv).toHaveBeenCalled());

    const lines = mockShareCsv.mock.lastCall![1].split("\n");
    expect(lines).toHaveLength(4);
    expect(lines.find((l) => l.startsWith("3;"))).toMatch(/;Cancelado;.*;900,00$/);
  });
});
