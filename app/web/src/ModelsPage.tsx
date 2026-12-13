import { useEffect, useMemo, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { Selector } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  fetchSettingsModels,
  saveTitleModel,
  setModelDisabled,
  type SettingsModelInfo,
  type SettingsModelsResponse,
} from "./api.ts";

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

type ProviderGroup = { providerID: string; name: string; models: SettingsModelInfo[] };

export default function ModelsPage() {
  const [data, setData] = useState<SettingsModelsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [openProviders, setOpenProviders] = useState<ReadonlySet<string>>(new Set());
  const [titleSaving, setTitleSaving] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await fetchSettingsModels();
        if (cancelled) return;
        setData(result);
        const firstProvider = result.models[0]?.providerID;
        if (firstProvider) setOpenProviders(new Set([firstProvider]));
      } catch (err) {
        if (!cancelled) setError(errorText(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const groups = useMemo<ProviderGroup[]>(() => {
    if (!data) return [];
    const nameById = new Map(data.providers.map((p) => [p.id, p.name]));
    const byProvider = new Map<string, ProviderGroup>();
    for (const m of data.models) {
      let group = byProvider.get(m.providerID);
      if (!group) {
        group = { providerID: m.providerID, name: nameById.get(m.providerID) ?? m.providerID, models: [] };
        byProvider.set(m.providerID, group);
      }
      group.models.push(m);
    }
    return [...byProvider.values()];
  }, [data]);

  const query = search.trim().toLowerCase();
  const visibleGroups = useMemo(() => {
    if (!query) return groups;
    return groups
      .map((g) => ({
        ...g,
        models: g.models.filter((m) =>
          `${m.name} ${m.id} ${g.name}`.toLowerCase().includes(query),
        ),
      }))
      .filter((g) => g.models.length > 0);
  }, [groups, query]);

  const titleOptions = useMemo(() => {
    if (!data) return [{ value: "__auto", label: "Automatic" }];
    return [
      { value: "__auto", label: "Automatic" },
      ...groups.map((g) => ({
        type: "section" as const,
        title: g.name,
        options: g.models.map((m) => ({
          value: `${g.providerID}/${m.id}`,
          label: m.name,
          description: g.providerID,
        })),
      })),
    ];
  }, [data, groups]);

  const onTitleChange = (value: string | null) => {
    const next = !value || value === "__auto" ? null : value;
    setTitleSaving(true);
    setError(null);
    saveTitleModel(next)
      .then((res) => setData((prev) => (prev ? { ...prev, titleModel: res.titleModel } : prev)))
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setTitleSaving(false));
  };

  const onToggle = (m: SettingsModelInfo, enabled: boolean) => {
    const key = `${m.providerID}/${m.id}`;
    setTogglingKey(key);
    setError(null);
    setModelDisabled(m.providerID, m.id, !enabled)
      .then(() => fetchSettingsModels())
      .then((fresh) => {
        setData(fresh);
        setOpenProviders((prev) => new Set(prev).add(m.providerID));
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setTogglingKey(null));
  };

  const searching = query.length > 0;

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={1}>Models</Heading>
        <Text type="supporting" color="secondary">
          Pilih model yang muncul di pemilih model.
        </Text>
      </VStack>

      {error ? <Banner status="error" title={error} /> : null}
      {loading ? (
        <HStack gap={2} vAlign="center">
          <Spinner size="sm" aria-label="Memuat model" />
          <Text type="supporting" color="secondary">
            Memuat model…
          </Text>
        </HStack>
      ) : null}

      <HStack justify="between" vAlign="center" wrap="wrap">
        <VStack gap={0.5}>
          <Text weight="semibold">Title generation model</Text>
          <Text type="supporting" color="secondary">
            Model yang dipakai untuk membuat dan membuat ulang judul sesi.
          </Text>
        </VStack>
        <Selector
          label="Title generation model"
          isLabelHidden
          hasSearch
          searchPlaceholder="Cari model title…"
          width={300}
          options={titleOptions}
          value={data?.titleModel ?? "__auto"}
          onChange={onTitleChange}
          isLoading={titleSaving}
        />
      </HStack>

      {data?.defaultModel ? (
        <Text type="supporting" color="secondary">
          {`Model default katalog (dari config): ${data.defaultModel.providerID}/${data.defaultModel.id}`}
        </Text>
      ) : null}

      <TextInput
        label="Cari model"
        isLabelHidden
        placeholder="Cari model…"
        value={search}
        onChange={setSearch}
      />

      {visibleGroups.map((group, gi) => {
        const isOpen = searching || openProviders.has(group.providerID);
        return (
          <VStack gap={2} key={group.providerID}>
            <Collapsible
              trigger={
                <HStack gap={1.5} vAlign="center">
                  <Text weight="semibold">{group.name}</Text>
                  <Text type="supporting" color="secondary">
                    {group.models.length} model
                  </Text>
                </HStack>
              }
              isOpen={isOpen}
              onOpenChange={(open) =>
                setOpenProviders((prev) => {
                  const next = new Set(prev);
                  if (open) next.add(group.providerID);
                  else next.delete(group.providerID);
                  return next;
                })
              }
            >
              <VStack gap={1.5}>
                {group.models.map((m) => {
                  const key = `${m.providerID}/${m.id}`;
                  return (
                    <HStack key={m.id} justify="between" vAlign="center" wrap="wrap">
                      <VStack gap={0.5}>
                        <Text>{m.name}</Text>
                        <Text type="supporting" color="secondary">
                          {key}
                          {m.status && m.status !== "active" ? ` · ${m.status}` : ""}
                        </Text>
                      </VStack>
                      <Switch
                        label={m.name}
                        isLabelHidden
                        value={m.enabled}
                        isDisabled={togglingKey === key}
                        onChange={(checked) => onToggle(m, checked)}
                      />
                    </HStack>
                  );
                })}
              </VStack>
            </Collapsible>
            {gi < visibleGroups.length - 1 ? <Divider /> : null}
          </VStack>
        );
      })}

      {!loading && visibleGroups.length === 0 ? (
        <Text type="supporting" color="secondary">
          Tidak ada model yang cocok.
        </Text>
      ) : null}
    </VStack>
  );
}
