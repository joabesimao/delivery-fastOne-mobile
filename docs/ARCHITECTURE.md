# Arquitetura — FastOne Mobile

App Expo (React Native) único para **entregador** e **gestor/operador**, consumindo a API `nodejs-backend-delivery-manager`.

## Princípios

- **Feature-first + Clean Architecture por módulo.** Cada domínio de negócio (`auth`, `deliveries`, `fleet`, `notifications`…) é um módulo isolado com as mesmas camadas do backend. Times/PRs crescem por módulo sem conflito.
- **Regra de dependência:** as setas apontam para dentro. `presentation → data → domain`; `infra` implementa protocolos de `data`. O `domain` é TypeScript puro. O ESLint (`no-restricted-imports`) quebra o build se alguém violar isso.
- **Composition root único** em `src/main`: é o único lugar que conhece as implementações concretas (fetch, SecureStore, socket). Trocar uma implementação (ex.: axios, MMKV) mexe só ali.
- **Estado de servidor ≠ estado de cliente.** Dados da API vivem no react-query (cache, dedupe, paginação). A sessão vive no `SessionManager` (fonte única), lido pela UI com `useSyncExternalStore`.
- **Toda resposta da API é validada na borda** (zod nos DTOs + mapper para entidade). Contrato quebrado vira erro tipado, não `undefined` no meio da tela.
- **Regra de autorização fica no backend.** O app só esconde botões.

## Camadas

```
src/
  app/                    rotas do Expo Router (finas: só montam telas de presentation)
  main/                   composition root: env, container de dependências, providers
  core/                   técnico e transversal, sem regra de negócio
    errors/               AppError com `kind` (network, timeout, unauthorized, …)
    http/                 HttpClient (interface) + FetchHttpClient (timeout, retry, refresh)
    storage/              KeyValueStorage (SecureStore no nativo, localStorage no web)
    query/                queryClient + integração AppState/NetInfo
  shared/                 design system (tema claro/escuro, UI, inputs, gráficos, exportação)
  modules/<feature>/
    domain/               entidades, regras puras, contratos de repositório
    data/                 casos de uso (orquestram o domain via protocolos)
    infra/                implementações: HTTP repositories, DTOs (zod), mappers
    presentation/         telas, componentes, hooks (react-query), stores
```

## Robustez e escala

Muitos aparelhos falando com a mesma API exigem que o cliente seja "bem-comportado":

- **Timeout** em toda requisição (AbortController) e cancelamento quando a tela sai.
- **Retry só no que é seguro:** métodos idempotentes, erro de rede/5xx/429, com **backoff exponencial + jitter** (evita que milhares de apps batam juntos após uma queda) e respeito ao `Retry-After`.
- **Refresh de token single-flight:** várias requisições com 401 disparam um único refresh.
- **Paginação** (`useInfiniteQuery`) onde a API pagina (avisos) e listas virtualizadas.
- **Tempo real com moderação:** socket invalida cache em vez de recarregar tudo; reconexão com backoff.
- **Offline-aware:** NetInfo alimenta o `onlineManager`; ações bloqueadas sem rede no MVP.

## Rotas e perfis

```
src/app/
  login.tsx                      só sem sessão
  index.tsx                      redireciona: entregador → /deliveries, gestor → /dashboard
  (tabs)/                        abas; Tabs.Protected esconde as de outro perfil
    dashboard more               gestor (admin, gerente_estoque, user); "more" = menu lateral do web
    fleet profile                entregador
    deliveries notifications     todos
  delivery/[id]  fuel-refill  oil-change                          todos
  search  new-delivery  clients/  deliverymen/  vehicles/
  cities  neighborhoods  fuel-refills  oil-changes  reports/                gestor
  users/  broadcast              admin
  products/                      desligada (PRODUCTS_ENABLED)
  settings/fleet                 admin e gerente de estoque
```

Os guardas de rota espelham os grupos de papéis do backend (`src/main/config/roles.ts`)
em `modules/auth/domain/Session.ts` (`canOperate`, `isFleetManager`, `isAdmin`). É só para
não mostrar o que vai dar 403: quem bloqueia é a API.

## Paridade com o painel web

| Web                                                    | Mobile                                         |
| ------------------------------------------------------ | ---------------------------------------------- |
| Dashboard (KPIs, desempenho, ranking, últimas)         | aba Painel                                     |
| Lista de clientes / Cadastrar cliente                  | Mais → Clientes                                |
| Relatórios do dashboard / das entregas / ranking (CSV) | Mais → Relatórios                              |
| Realizar entrega (folha A4/térmica)                    | Mais → Realizar entrega, botão na aba Entregas |
| Finalizar entrega / listagem com filtros               | aba Entregas + detalhe                         |
| Entregadores, veículos, cidades, bairros               | Mais → Cadastros                               |
| Abastecimento / troca de óleo (listas, edição)         | Mais → Cadastros; entregador na aba Frota      |
| Usuários (staff)                                       | Mais → Usuários (admin)                        |
| Configurações visuais / de frota                       | Aparência / Configurações de frota             |
| Sino de avisos + Enviar aviso                          | aba Avisos (+ botão do admin)                  |
| Busca global do cabeçalho                              | ícone de busca no Painel e em Entregas         |

O chat foi retirado do app. Ficaram de fora também o modal de perfil (foto, apelido) e a troca de unidade: no web eles
importam hooks que não existem no repositório, e o backend não tem `/me` nem rota de unidade.
Produtos está desativado no web e fica oculto no app: o módulo continua no código, desligado por
`PRODUCTS_ENABLED` (`src/shared/features.ts`), que tira o item do menu e bloqueia as rotas.
Clientes, entregadores e usuários são ordenados por id (mais recentes ou mais antigos), como no web.
O tema segue o do sistema.

## Contrato com a API

- **Sem `/me`.** Nome e perfil vêm da resposta do `/login`; o id da conta vem do evento `session:ready` do socket.
- **Vínculo conta → entregador.** O cadastro do entregador tem `accountId` (número, ou `null` para desvincular), definido pelo admin. A API filtra pedidos e veículos pela conta do entregador; o app não filtra nada por conta própria. Sem vínculo, o entregador não vê pedidos nem veículos. "Meu veículo" (salvo no aparelho) serve só para abastecimento e troca de óleo.
- **Sem paginação em `/orderDelivery`.** A lista vem inteira e é filtrada no aparelho, com `FlatList` virtualizada. O relatório de entregas é calculado sobre essa lista, como no web.
- **Status:** `actived` (Pendente) → `delivered` (Em Trânsito) → `finished` (Entregue), só para a frente. `canceled` (Cancelado) só a partir de `actived` ou `delivered`, e não por entregador. Finalizar e cancelar não são repetidos automaticamente, porque a API responde 409 para pedido já encerrado. Cancelados ficam fora dos totais do relatório e aparecem no gráfico por status.
- **Listas vazias respondem 204** (`/client`, `/register`): o repositório trata como lista vazia.
- **Preço do litro** tem 3 casas decimais; o total é arredondado em centavos, como no web.
- **Produtos** são paginados em até 100; o app busca todas as páginas. Imagens vão em base64, reduzidas para 1280 px em JPEG, porque a API recusa acima de 5 MB.
- **Push e foto de comprovante** ainda não existem no app.

## Fluxo de trabalho

- Branches a partir de `develop`; PR pequeno por etapa; `main` recebe releases.
- `npm run validate` = typecheck + lint + format + testes (o mesmo que o CI roda).
- Plano completo: `delivery-fastOne-front/docs-local/mobile-plan-v2.md`.

## Deploy da versão web (Vercel)

O `vercel.json` gera o app web com `expo export -p web` (SPA em `dist/`) e manda toda rota
para o `index.html`. No projeto do Vercel, defina `EXPO_PUBLIC_API_URL` com a URL da API
(ex.: `https://fastone-api.vercel.app/api`): as variáveis `EXPO_PUBLIC_*` são embutidas no
build, então mudar o valor exige um novo deploy. A URL do app web precisa estar em
`CORS_ORIGINS` na API. Os apps Android/iOS continuam saindo pelo EAS, com a mesma variável.
