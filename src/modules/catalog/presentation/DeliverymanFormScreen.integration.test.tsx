import type { HttpRequest } from "@/core/http/HttpClient";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/main/queryKeys";
import { DeliverymanFormScreen } from "./DeliverymanScreens";
const mockRequest = jest.fn<Promise<unknown>, [HttpRequest]>();
let mockSession = { status: "signedIn", session: { role: "admin", name: "Ana" } };

jest.mock("@/main/container", () => {
  const http = { request: (req: unknown) => mockRequest(req as never) };
  return {
    container: {
      sessionManager: { subscribe: () => () => undefined, getState: () => mockSession },
      catalog: new (jest.requireActual(
        "@/modules/catalog/infra/HttpCatalogRepository",
      ).HttpCatalogRepository)(http),
      accounts: new (jest.requireActual(
        "@/modules/users/infra/HttpAccountRepository",
      ).HttpAccountRepository)(http),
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
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn() }),
  useLocalSearchParams: () => ({ id: "1" }),
}));

const person = (id: number, over: Record<string, unknown>) => ({
  id,
  name: "Carlos",
  lastName: "Lima",
  phone: "61988887777",
  cpf: "52998224725",
  numberQualification: "123456",
  accountId: null,
  ...over,
});

const account = (id: number, name: string, role = "entregador", active = true) => ({
  id,
  name,
  email: `${id}@fastone.test`,
  role,
  active,
});

const accounts = [
  account(5, "Carlos"),
  account(6, "Livre"),
  account(7, "Ocupada"),
  account(8, "Gestora", "admin"),
  account(9, "Parada", "entregador", false),
];

const serve = (accountId: number | null, { accountsFail = false } = {}) =>
  mockRequest.mockImplementation(async (req) => {
    if (req.method === "GET" && req.path === "/deliveryman") {
      return [
        person(1, { accountId }),
        person(2, {
          phone: "61977776666",
          cpf: "11144477735",
          numberQualification: "999",
          accountId: 7,
        }),
      ];
    }
    if (req.method === "GET" && req.path === "/account") {
      if (accountsFail) throw AppError.fromStatus(500);
      return accounts;
    }
    if (req.method === "PUT" && req.path === "/deliveryman/1") return null;
    throw new Error(`requisição inesperada ${req.method} ${req.path}`);
  });

const picker = (current: string) =>
  screen.findByRole("button", { name: `Conta de acesso: ${current}` });

const save = async () => {
  await fireEvent.press(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  const body = mockRequest.mock.calls.map(([req]) => req).find((r) => r.method === "PUT")?.body;
  return JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
};

describe("DeliverymanFormScreen (integração)", () => {
  beforeEach(() => mockBack.mockReset());

  it("INT-3.1 vincular uma conta envia accountId", async () => {
    serve(null);
    await renderScreen(<DeliverymanFormScreen />);

    await fireEvent.press(await picker("Sem conta vinculada"));
    await fireEvent.press(screen.getByText("Livre (6@fastone.test)"));

    expect(await save()).toMatchObject({ accountId: 6 });
  });

  it("INT-3.2 salvar sem mexer no campo não envia accountId", async () => {
    serve(5);
    await renderScreen(<DeliverymanFormScreen />);
    await picker("Carlos (5@fastone.test)");

    expect(await save()).not.toHaveProperty("accountId");
  });

  it("INT-3.3 falha ao listar contas mantém o rótulo e não envia accountId", async () => {
    serve(5, { accountsFail: true });
    await renderScreen(<DeliverymanFormScreen />);

    expect(
      await screen.findByText("Não foi possível carregar as contas. O vínculo atual será mantido."),
    ).toBeTruthy();
    expect(await picker("Conta #5")).toBeTruthy();
    expect(await save()).not.toHaveProperty("accountId");
  });

  it("INT-3.4 'Sem conta vinculada' envia null", async () => {
    serve(5);
    await renderScreen(<DeliverymanFormScreen />);

    await fireEvent.press(await picker("Carlos (5@fastone.test)"));
    await fireEvent.press(screen.getByText("Sem conta vinculada"));

    expect(await save()).toHaveProperty("accountId", null);
  });

  it("INT-3.5 não oferece conta de outro entregador nem de outro perfil", async () => {
    serve(5);
    await renderScreen(<DeliverymanFormScreen />);

    await fireEvent.press(await picker("Carlos (5@fastone.test)"));

    expect(screen.getByText("Livre (6@fastone.test)")).toBeTruthy();
    expect(screen.getByText("Parada (9@fastone.test) · inativa")).toBeTruthy();
    expect(screen.queryByText("Ocupada (7@fastone.test)")).toBeNull();
    expect(screen.queryByText("Gestora (8@fastone.test)")).toBeNull();
  });

  it("INT-3.6 cache sem vínculo e refetch com conta 5: salvar o telefone não apaga o vínculo", async () => {
    let deliver: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (deliver = resolve));
    serve(5);
    const respond = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation(async (req) => {
      if (req.method === "GET" && req.path === "/deliveryman") await released;
      return respond(req);
    });
    client.setQueryData(
      queryKeys.catalogDeliverymen,
      [
        {
          id: 1,
          name: "Carlos",
          lastName: "Lima",
          phone: "61988887777",
          cpf: "52998224725",
          qualification: "123456",
          accountId: null,
        },
      ],
      { updatedAt: 0 },
    );
    await renderScreen(<DeliverymanFormScreen />);
    await picker("Sem conta vinculada");

    await fireEvent.changeText(screen.getByLabelText("Telefone"), "61955554444");
    await act(async () => deliver());

    expect(await picker("Carlos (5@fastone.test)")).toBeTruthy();
    const body = await save();
    expect(body).toMatchObject({ phone: "61955554444" });
    expect(body).not.toHaveProperty("accountId");
  });
});
