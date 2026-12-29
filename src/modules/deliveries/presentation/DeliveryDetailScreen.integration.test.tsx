import type { HttpRequest } from "@/core/http/HttpClient";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { AppError } from "@/core/errors/AppError";
import { Alert, type AlertButton } from "react-native";
import { DeliveryDetailScreen } from "./DeliveryDetailScreen";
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

jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({ id: "12" }) }));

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

let serverStatus = "actived";

const serve = (put?: () => Promise<unknown>) =>
  mockRequest.mockImplementation(async (req) => {
    if (req.method === "GET" && req.path === "/orderDelivery/12") return order(12, serverStatus);
    if (req.method === "PUT" && req.path === "/orderDelivery/12") {
      if (put) return put();
      serverStatus = (req.body as { status: string }).status;
      return order(12, serverStatus);
    }
    throw new Error(`requisição inesperada ${req.method} ${req.path}`);
  });

const puts = () => mockRequest.mock.calls.map(([req]) => req).filter((r) => r.method === "PUT");

let alert: jest.SpyInstance;

const answer = async (label: string) => {
  const buttons = alert.mock.lastCall?.[2] as AlertButton[];
  await act(async () => buttons.find((b) => b.text === label)?.onPress?.());
};

const cancelButton = () => screen.queryByRole("button", { name: "Cancelar pedido" });

describe("DeliveryDetailScreen (integração)", () => {
  beforeEach(() => {
    serverStatus = "actived";
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  });

  afterEach(() => alert.mockRestore());

  it.each(["actived", "delivered"])(
    "INT-2.1 admin cancela pedido %s: PUT canceled sem retry e banner de sucesso",
    async (status) => {
      serverStatus = status;
      serve();
      await renderScreen(<DeliveryDetailScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: "Cancelar pedido" }));
      expect(alert.mock.lastCall?.[0]).toBe("Cancelar pedido?");
      expect(puts()).toHaveLength(0);
      await answer("Cancelar pedido");

      expect(await screen.findByText("Pedido cancelado.")).toBeTruthy();
      expect(puts()).toEqual([
        {
          method: "PUT",
          path: "/orderDelivery/12",
          body: { status: "canceled" },
          idempotent: false,
        },
      ]);
      expect(screen.getByText("Cancelado")).toBeTruthy();
      expect(cancelButton()).toBeNull();
    },
  );

  it("INT-2.2 'Voltar' não chama a API", async () => {
    serve();
    await renderScreen(<DeliveryDetailScreen />);

    await fireEvent.press(await screen.findByRole("button", { name: "Cancelar pedido" }));
    await answer("Voltar");

    expect(puts()).toHaveLength(0);
    expect(screen.getByText("Pendente")).toBeTruthy();
    expect(cancelButton()).toBeTruthy();
  });

  it("INT-2.3 entregador não vê o botão de cancelar", async () => {
    signInAs("entregador");
    serve();
    await renderScreen(<DeliveryDetailScreen />);

    expect(await screen.findByRole("button", { name: "Saí para entrega" })).toBeTruthy();
    expect(cancelButton()).toBeNull();
  });

  it.each([
    ["finished", "Entregue"],
    ["canceled", "Cancelado"],
  ])("INT-2.4 pedido %s não tem ações", async (status, label) => {
    serverStatus = status;
    serve();
    await renderScreen(<DeliveryDetailScreen />);

    expect(await screen.findByText(label)).toBeTruthy();
    for (const name of [
      "Saí para entrega",
      "Finalizar entrega",
      "Cancelar pedido",
      "Trocar",
      "Atribuir",
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("INT-2.5 durante a requisição o pedido segue aberto com o botão carregando", async () => {
    let respond: () => void = () => undefined;
    serve(
      () =>
        new Promise((resolve) => {
          respond = () => {
            serverStatus = "canceled";
            resolve(order(12, serverStatus));
          };
        }),
    );
    await renderScreen(<DeliveryDetailScreen />);

    await fireEvent.press(await screen.findByRole("button", { name: "Cancelar pedido" }));
    await answer("Cancelar pedido");

    await waitFor(() => expect(cancelButton()).toBeDisabled());
    expect(within(cancelButton()!).getByRole("progressbar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Saí para entrega" })).toBeDisabled();
    expect(screen.getByText("Pendente")).toBeTruthy();
    expect(screen.queryByText("Cancelado")).toBeNull();
    expect(screen.queryByText("Pedido cancelado.")).toBeNull();

    await act(async () => respond());

    expect(await screen.findByText("Pedido cancelado.")).toBeTruthy();
    expect(screen.getByText("Cancelado")).toBeTruthy();
    expect(cancelButton()).toBeNull();
  });

  it("INT-2.6 conflito 409 mostra a mensagem e recarrega o pedido", async () => {
    serve(async () => {
      serverStatus = "delivered";
      throw AppError.fromStatus(409);
    });
    await renderScreen(<DeliveryDetailScreen />);

    await fireEvent.press(await screen.findByRole("button", { name: "Cancelar pedido" }));
    await answer("Cancelar pedido");

    expect(
      await screen.findByText(
        "Este pedido já foi atualizado por outra pessoa. Os dados foram recarregados.",
      ),
    ).toBeTruthy();
    expect(await screen.findByText("Em Trânsito")).toBeTruthy();
    expect(screen.queryByText("Pedido cancelado.")).toBeNull();
    expect(cancelButton()).toBeEnabled();
    expect(puts()).toHaveLength(1);
  });
});
