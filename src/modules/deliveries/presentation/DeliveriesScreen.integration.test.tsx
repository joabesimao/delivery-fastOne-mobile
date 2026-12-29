import type { HttpRequest } from "@/core/http/HttpClient";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { DeliveriesScreen } from "./DeliveriesScreen";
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

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));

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

const serve = (orders: unknown[]) =>
  mockRequest.mockImplementation(async (req) => {
    if (req.method === "GET" && req.path === "/orderDelivery") return orders;
    throw new Error(`requisição inesperada ${req.method} ${req.path}`);
  });

const tab = (name: string) => screen.getByRole("tab", { name });

describe("DeliveriesScreen (integração)", () => {
  it("INT-1.1 abre com cancelado na lista, conta as 4 abas e mostra o pedido em Canceladas", async () => {
    serve([
      order(1, "actived"),
      order(2, "delivered"),
      order(3, "delivered"),
      order(4, "finished"),
      order(5, "canceled"),
    ]);
    await renderScreen(<DeliveriesScreen />);

    expect(await screen.findByText("Cliente 1")).toBeTruthy();
    expect(tab("Pendentes, 1")).toBeTruthy();
    expect(tab("Em trânsito, 2")).toBeTruthy();
    expect(tab("Entregues, 1")).toBeTruthy();
    expect(tab("Canceladas, 1")).toBeTruthy();
    expect(screen.queryByText("Cliente 5")).toBeNull();

    await fireEvent.press(tab("Canceladas, 1"));

    expect(screen.getByText("Cliente 5")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pedido 5, Cliente 5, Cancelado" })).toBeTruthy();
    expect(screen.queryByText("Cliente 1")).toBeNull();
  });

  it("INT-1.2 entregador vê todos os pedidos devolvidos pela API", async () => {
    signInAs("entregador");
    serve([
      order(1, "actived"),
      order(2, "actived", { deliveryman: { id: 99, name: "Outro" } }),
      order(3, "actived", { deliveryman: null }),
    ]);
    await renderScreen(<DeliveriesScreen />);

    expect(await screen.findByText("Cliente 1")).toBeTruthy();
    expect(screen.getByText("Cliente 2")).toBeTruthy();
    expect(screen.getByText("Cliente 3")).toBeTruthy();
    expect(tab("Pendentes, 3")).toBeTruthy();
    expect(screen.queryByText("Nova entrega")).toBeNull();
  });

  it("INT-1.3 entregador sem pedidos vê a orientação de vínculo", async () => {
    signInAs("entregador");
    serve([]);
    await renderScreen(<DeliveriesScreen />);

    expect(await screen.findByText("Nenhuma entrega para você")).toBeTruthy();
    expect(screen.getByText(/vincular sua conta ao seu cadastro de entregador/)).toBeTruthy();
  });

  it("INT-1.4 admin sem pedidos não recebe a orientação de vínculo", async () => {
    serve([]);
    await renderScreen(<DeliveriesScreen />);

    expect(await screen.findByText("Nenhuma entrega aqui")).toBeTruthy();
    expect(screen.queryByText("Nenhuma entrega para você")).toBeNull();
  });
});
