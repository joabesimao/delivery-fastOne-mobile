import { makeStyles, useTheme } from "@/shared/ThemeProvider";
import { canOperate, isCourier } from "@/modules/auth/domain/Session";
import { SearchField, Select } from "@/shared/inputs";
import { Fab, FormSheet, GroupedItem, GroupSeparator } from "@/shared/layout";
import { useSession } from "@/modules/auth/presentation/useSession";
import { describeError } from "@/shared/errors";
import { spacing } from "@/shared/theme";
import { Banner, Button, EmptyState, ErrorState, LoadingState, Segmented } from "@/shared/ui";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import {
  activeFilterCount,
  countByStatus,
  filterOptions,
  matchesFilters,
  matchesSearch,
  NO_FILTERS,
  sortForWork,
  type Delivery,
  type DeliveryFilters,
  type DeliveryStatus,
} from "../domain/Delivery";
import { DeliveryCard } from "./components";
import { useDeliveries } from "./hooks";

export function DeliveriesScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { role } = useSession();
  const courier = isCourier(role);
  const deliveries = useDeliveries();

  const [status, setStatus] = useState<DeliveryStatus>("actived");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<DeliveryFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = activeFilterCount(filters);

  const scoped = useMemo(
    () => (deliveries.data ?? []).filter((d) => matchesFilters(d, filters)),
    [deliveries.data, filters],
  );

  const options = useMemo(
    () => filterOptions(deliveries.data ?? [], filters.city),
    [deliveries.data, filters.city],
  );

  const counts = useMemo(() => countByStatus(scoped), [scoped]);

  const visible = useMemo(
    () => sortForWork(scoped.filter((d) => d.status === status && matchesSearch(d, search))),
    [scoped, status, search],
  );

  const openDelivery = useCallback((id: number) => router.push(`/delivery/${id}`), [router]);

  const renderItem = useCallback(
    ({ item, index }: { item: Delivery; index: number }) => (
      <GroupedItem index={index} count={visible.length}>
        <DeliveryCard delivery={item} showDeliveryman={!courier} onPress={openDelivery} />
      </GroupedItem>
    ),
    [courier, openDelivery, visible.length],
  );

  if (deliveries.isPending) return <LoadingState message="Carregando entregas..." />;
  if (deliveries.isError && !deliveries.data) {
    return <ErrorState message={describeError(deliveries.error)} onRetry={deliveries.refetch} />;
  }

  return (
    <View style={styles.flex}>
      <FlatList
        data={visible}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={GroupSeparator}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={deliveries.isRefetching}
            onRefresh={() => void deliveries.refetch()}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            {deliveries.isError ? (
              <Banner tone="error" message={describeError(deliveries.error)} />
            ) : null}

            <SearchField
              value={search}
              onChangeText={setSearch}
              placeholder="Cliente, endereço, nº do pedido..."
            />

            {!courier ? (
              <Button
                title={
                  filterCount > 0
                    ? `Filtros (${filterCount})`
                    : "Filtrar por entregador, cidade ou bairro"
                }
                variant="ghost"
                icon="options-outline"
                onPress={() => setFiltersOpen(true)}
                style={styles.filters}
              />
            ) : null}

            <Segmented
              scrollable
              value={status}
              onChange={setStatus}
              options={[
                { value: "actived", label: "Pendentes", count: counts.actived },
                { value: "delivered", label: "Em trânsito", count: counts.delivered },
                { value: "finished", label: "Entregues", count: counts.finished },
                { value: "canceled", label: "Canceladas", count: counts.canceled },
              ]}
            />
          </View>
        }
        ListEmptyComponent={
          courier && !search && deliveries.data?.length === 0 ? (
            <EmptyState
              icon="cube-outline"
              title="Nenhuma entrega para você"
              description="Se há pedidos seus que não aparecem, peça ao administrador para vincular sua conta ao seu cadastro de entregador."
            />
          ) : (
            <EmptyState
              icon="cube-outline"
              title={search ? "Nada encontrado" : "Nenhuma entrega aqui"}
              description={
                search
                  ? "Nenhuma entrega corresponde à busca."
                  : "Quando houver entregas neste status, elas aparecem aqui."
              }
            />
          )
        }
      />
      {canOperate(role) ? (
        <Fab label="Nova entrega" onPress={() => router.push("/new-delivery")} />
      ) : null}
      <FormSheet
        visible={filtersOpen}
        title="Filtros"
        onClose={() => setFiltersOpen(false)}
        footer={
          <>
            <Button
              title="Limpar"
              variant="secondary"
              onPress={() => setFilters(NO_FILTERS)}
              style={styles.flex}
            />
            <Button title="Aplicar" onPress={() => setFiltersOpen(false)} style={styles.flex} />
          </>
        }
      >
        <Select
          label="Entregador"
          value={filters.deliverymanId}
          options={[
            { value: 0, label: "Sem entregador" },
            ...options.deliverymen.map((d) => ({ value: d.id, label: d.name })),
          ]}
          onChange={(deliverymanId) => setFilters((f) => ({ ...f, deliverymanId }))}
          placeholder="Todos"
          allowClear
        />
        <Select
          label="Cidade"
          value={filters.city}
          options={options.cities.map((c) => ({ value: c, label: c }))}
          onChange={(city) => setFilters((f) => ({ ...f, city, neighborhood: null }))}
          placeholder="Todas"
          allowClear
        />
        <Select
          label="Bairro"
          value={filters.neighborhood}
          options={options.neighborhoods.map((n) => ({ value: n, label: n }))}
          onChange={(neighborhood) => setFilters((f) => ({ ...f, neighborhood }))}
          placeholder="Todos"
          allowClear
        />
      </FormSheet>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  flex: { flex: 1 },
  list: { padding: spacing.lg, paddingBottom: 96, flexGrow: 1 },
  header: { gap: spacing.md, marginBottom: spacing.md },
  filters: { alignSelf: "flex-start", marginLeft: -spacing.sm },
}));
