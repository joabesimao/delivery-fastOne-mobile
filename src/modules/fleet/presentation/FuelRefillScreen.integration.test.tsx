import type { HttpRequest } from "@/core/http/HttpClient";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { formatCurrency } from "@/shared/format";
import { FuelRefillScreen } from "./FleetForms";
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
      fleet: new (jest.requireActual(
        "@/modules/fleet/infra/HttpFleetRepository",
      ).HttpFleetRepository)(http),
      vehiclePreference: { get: async () => 1, set: async () => undefined },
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

const mockBack = jest.fn();
let mockParams: { id?: string } = {};
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

const record = {
  id: 3,
  vehicleId: 1,
  deliverymanId: 7,
  km: 15000,
  liters: "8.5",
  pricePerLiter: "6.199",
  totalValue: "52.70",
  refillDate: "2026-12-10T00:00:00.000Z",
};

const serve = () =>
  mockRequest.mockImplementation(async (req) => {
    if (req.method !== "GET") return null;
    if (req.path === "/fuel-refill") return [record];
    if (req.path === "/oil-change-log") return [];
    if (req.path === "/vehicle") {
      return [{ id: 1, plate: "ABC1D23", model: "CG 160", deliverymanId: 7 }];
    }
    if (req.path === "/deliveryman") return [{ id: 7, name: "Carlos" }];
    throw new Error(`requisição inesperada ${req.method} ${req.path}`);
  });

const submit = async (title: string) => {
  await fireEvent.press(screen.getByRole("button", { name: title }));
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  return mockRequest.mock.calls.map(([req]) => req).find((r) => r.method !== "GET");
};

describe("FuelRefillScreen (integração)", () => {
  beforeEach(() => {
    mockBack.mockReset();
    mockParams = {};
    serve();
  });

  it("INT-4.1 edição preserva o preço de 3 casas e o total gravado", async () => {
    mockParams = { id: "3" };
    await renderScreen(<FuelRefillScreen />);

    expect((await screen.findByLabelText("Preço por litro")).props.value).toBe("6,199");
    expect(screen.getByText(formatCurrency(52.7))).toBeTruthy();

    expect(await submit("Salvar alterações")).toMatchObject({
      method: "PUT",
      path: "/fuel-refill/3",
      body: {
        km: 15000,
        liters: 8.5,
        pricePerLiter: 6.199,
        totalValue: 52.7,
        refillDate: "2026-12-10",
      },
    });
  });

  it("INT-4.2 mudar o preço recalcula o total", async () => {
    mockParams = { id: "3" };
    await renderScreen(<FuelRefillScreen />);

    await fireEvent.changeText(await screen.findByLabelText("Preço por litro"), "6299");

    expect(screen.getByText(formatCurrency(53.54))).toBeTruthy();
    expect(await submit("Salvar alterações")).toMatchObject({
      body: { pricePerLiter: 6.299, totalValue: 53.54 },
    });
  });

  it("INT-4.3 digitar 6199 vira 6,199 e é enviado como 6.199", async () => {
    signInAs("entregador");
    await renderScreen(<FuelRefillScreen />);
    await screen.findByText(/ABC1D23/);

    await fireEvent.changeText(screen.getByLabelText("Quilometragem atual (km)"), "15200");
    await fireEvent.changeText(screen.getByLabelText("Litros"), "8,5");
    await fireEvent.changeText(screen.getByLabelText("Preço por litro"), "6199");

    expect(screen.getByLabelText("Preço por litro").props.value).toBe("6,199");
    expect(await submit("Registrar abastecimento")).toMatchObject({
      method: "POST",
      path: "/fuel-refill",
      body: { pricePerLiter: 6.199, liters: 8.5, totalValue: 52.69 },
    });
  });
});
