import { useCallback, useEffect, useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  activateCredential,
  connectProviderKey,
  fetchConnectedProviders,
  fetchProviderCatalog,
  removeCredential,
  type ConnectedProvider,
  type ProviderCatalogEntry,
  type ProviderConnection,
} from "./api.ts";
import { PlusIcon, TrashIcon } from "./icons.tsx";

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

type FormField = {
  key: string;
  title?: string;
  description?: string;
  type?: string;
  options?: Array<{ value: string; label: string }>;
};

function asFormFields(form: unknown): FormField[] {
  if (!Array.isArray(form)) return [];
  return form.filter(
    (f): f is FormField =>
      !!f && typeof f === "object" && typeof (f as FormField).key === "string",
  );
}

function connectionBadge(p: ConnectedProvider): string {
  return p.connections.some((c) => c.type === "credential") ? "Account" : "Environment";
}

function connectionStatusText(p: ConnectedProvider): string {
  const needsAuth = p.connections.find((c) => c.status === "needs_auth");
  if (needsAuth) return needsAuth.message ?? "Perlu autentikasi ulang";
  const hasActive = p.connections.some((c) => c.type === "credential" && c.active);
  if (hasActive) return "Default";
  return "Terhubung dari variabel environment";
}

export default function ProvidersPage() {
  const [connected, setConnected] = useState<ConnectedProvider[] | null>(null);
  const [catalog, setCatalog] = useState<ProviderCatalogEntry[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | number | boolean | string[]>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busyCredentialId, setBusyCredentialId] = useState<string | null>(null);

  const loadConnected = useCallback(async () => {
    try {
      setConnected(await fetchConnectedProviders());
    } catch (err) {
      setListError(errorText(err));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [conn, cat] = await Promise.all([fetchConnectedProviders(), fetchProviderCatalog("")]);
        if (cancelled) return;
        setConnected(conn);
        setCatalog(cat);
      } catch (err) {
        if (!cancelled) setListError(errorText(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void fetchProviderCatalog(q)
        .then((list) => {
          if (!cancelled) setCatalog(list);
        })
        .catch((err: unknown) => {
          if (!cancelled) setListError(errorText(err));
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const openConnect = (entry: ProviderCatalogEntry) => {
    setConnectingId((prev) => (prev === entry.id ? null : entry.id));
    setApiKey("");
    setAnswers({});
    setActionError(null);
  };

  const submitConnect = (entry: ProviderCatalogEntry) => {
    setSubmittingId(entry.id);
    setActionError(null);
    setSuccessNote(null);
    connectProviderKey(entry.id, apiKey, answers)
      .then(async () => {
        setSuccessNote(`Terhubung ke ${entry.name}.`);
        setConnectingId(null);
        setApiKey("");
        setAnswers({});
        await loadConnected();
      })
      .catch((err: unknown) => setActionError(errorText(err)))
      .finally(() => setSubmittingId(null));
  };

  const onActivate = (c: Extract<ProviderConnection, { type: "credential" }>) => {
    setBusyCredentialId(c.id);
    setActionError(null);
    activateCredential(c.id)
      .then(loadConnected)
      .catch((err: unknown) => setActionError(errorText(err)))
      .finally(() => setBusyCredentialId(null));
  };

  const onRemove = (c: Extract<ProviderConnection, { type: "credential" }>) => {
    setBusyCredentialId(c.id);
    setActionError(null);
    removeCredential(c.id)
      .then(async () => {
        setConfirmRemoveId(null);
        await loadConnected();
      })
      .catch((err: unknown) => setActionError(errorText(err)))
      .finally(() => setBusyCredentialId(null));
  };

  const renderFormField = (field: FormField) => {
    const label = field.title ?? field.key;
    const description = field.description;
    if (field.type === "boolean") {
      return (
        <Switch
          key={field.key}
          label={label}
          description={description}
          value={answers[field.key] === true}
          onChange={(checked) => setAnswers((prev) => ({ ...prev, [field.key]: checked }))}
        />
      );
    }
    if (field.type === "multiselect" && field.options) {
      const current = answers[field.key];
      const selected = Array.isArray(current) ? (current[0] ?? null) : null;
      return (
        <Selector
          key={field.key}
          label={label}
          description={description}
          hasClear
          options={field.options.map((o) => ({ value: String(o.value), label: o.label }))}
          value={selected}
          onChange={(v) =>
            setAnswers((prev) => ({ ...prev, [field.key]: v ? [v] : [] }))
          }
        />
      );
    }
    if (field.type === "string" && field.options) {
      return (
        <Selector
          key={field.key}
          label={label}
          description={description}
          hasClear
          options={field.options.map((o) => ({ value: String(o.value), label: o.label }))}
          value={typeof answers[field.key] === "string" ? (answers[field.key] as string) : null}
          onChange={(v) => setAnswers((prev) => ({ ...prev, [field.key]: v ?? "" }))}
        />
      );
    }
    const numeric = field.type === "number" || field.type === "integer";
    return (
      <TextInput
        key={field.key}
        label={label}
        description={description}
        value={answers[field.key] === undefined ? "" : String(answers[field.key])}
        onChange={(v) => {
          if (!numeric) {
            setAnswers((prev) => ({ ...prev, [field.key]: v }));
            return;
          }
          const parsed = Number(v);
          setAnswers((prev) => ({
            ...prev,
            [field.key]: v.trim() === "" ? "" : Number.isFinite(parsed) ? parsed : v,
          }));
        }}
      />
    );
  };

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={1}>Providers</Heading>
        <Text type="supporting" color="secondary">
          Hubungkan dan kelola provider model.
        </Text>
      </VStack>

      {listError ? <Banner status="error" title={listError} /> : null}
      {actionError ? <Banner status="error" title={actionError} /> : null}
      {successNote ? <Banner status="success" title={successNote} /> : null}
      {loading ? (
        <HStack gap={2} vAlign="center">
          <Spinner size="sm" aria-label="Memuat provider" />
          <Text type="supporting" color="secondary">
            Memuat provider…
          </Text>
        </HStack>
      ) : null}

      <VStack gap={2}>
        <Heading level={2}>Provider terhubung</Heading>
        {connected !== null && connected.length === 0 ? (
          <Text type="supporting" color="secondary">
            Belum ada provider terhubung. Hubungkan dari daftar di bawah atau lewat env var di server.
          </Text>
        ) : null}
        {(connected ?? []).map((p) => (
          <VStack gap={1.5} key={p.id}>
            <HStack justify="between" vAlign="center" wrap="wrap">
              <HStack gap={1.5} vAlign="center">
                <Text weight="semibold">{p.name}</Text>
                <Badge label={connectionBadge(p)} />
              </HStack>
              <Text type="supporting" color="secondary">
                {connectionStatusText(p)}
              </Text>
            </HStack>
            {p.connections.map((c, ci) =>
              c.type === "env" ? (
                <Text key={`env-${c.name}-${ci}`} type="supporting" color="secondary">
                  {c.name}
                </Text>
              ) : (
                <HStack key={c.id} justify="between" vAlign="center" wrap="wrap">
                  <Text type="supporting">
                    {c.label || "Credential"} · {c.method}
                    {c.status === "needs_auth" ? " · perlu autentikasi ulang" : ""}
                  </Text>
                  {confirmRemoveId === c.id ? (
                    <HStack gap={1}>
                      <Button
                        label="Yakin putuskan"
                        size="sm"
                        variant="primary"
                        isLoading={busyCredentialId === c.id}
                        onClick={() => onRemove(c)}
                      />
                      <Button
                        label="Batal"
                        size="sm"
                        variant="ghost"
                        isDisabled={busyCredentialId !== null}
                        onClick={() => setConfirmRemoveId(null)}
                      />
                    </HStack>
                  ) : (
                    <HStack gap={1}>
                      {!c.active ? (
                        <Button
                          label="Aktifkan"
                          variant="ghost"
                          size="sm"
                          isLoading={busyCredentialId === c.id}
                          isDisabled={busyCredentialId !== null}
                          onClick={() => onActivate(c)}
                        />
                      ) : null}
                      <IconButton
                        label={`Putuskan ${c.label || c.method}`}
                        tooltip="Putuskan"
                        icon={<Icon icon={TrashIcon} />}
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmRemoveId(c.id)}
                      />
                    </HStack>
                  )}
                </HStack>
              ),
            )}
          </VStack>
        ))}
      </VStack>

      <VStack gap={2}>
        <Heading level={2}>Provider populer</Heading>
        <TextInput
          label="Cari provider"
          isLabelHidden
          placeholder="Cari provider…"
          value={query}
          onChange={setQuery}
        />
        {catalog.length === 0 && !loading ? (
          <Text type="supporting" color="secondary">
            Tidak ada provider yang cocok.
          </Text>
        ) : null}
        {catalog.map((entry) => {
          const keyMethod = entry.methods.find((m) => m.type === "key");
          const methodHint = entry.methods.map((m) => m.label).find(Boolean);
          const expanded = connectingId === entry.id;
          return (
            <VStack gap={1.5} key={entry.id}>
              <HStack justify="between" vAlign="center" wrap="wrap">
                <VStack gap={0.5}>
                  <Text>{entry.name}</Text>
                  {methodHint ? (
                    <Text type="supporting" color="secondary">
                      {methodHint}
                    </Text>
                  ) : null}
                </VStack>
                {keyMethod ? (
                  <Button
                    label="Hubungkan"
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={PlusIcon} />}
                    onClick={() => openConnect(entry)}
                  />
                ) : (
                  <Text type="supporting" color="secondary">
                    OAuth — menyusul
                  </Text>
                )}
              </HStack>
              {expanded && keyMethod ? (
                <VStack gap={2}>
                  {asFormFields(keyMethod.form).map(renderFormField)}
                  <TextInput
                    label="API key"
                    placeholder="Tempel API key"
                    value={apiKey}
                    onChange={setApiKey}
                    onEnter={() => {
                      if (apiKey && submittingId === null) submitConnect(entry);
                    }}
                  />
                  <HStack gap={1.5}>
                    <Button
                      label="Hubungkan"
                      variant="primary"
                      size="sm"
                      isLoading={submittingId === entry.id}
                      isDisabled={!apiKey || submittingId !== null}
                      onClick={() => submitConnect(entry)}
                    />
                    <Button
                      label="Batal"
                      variant="ghost"
                      size="sm"
                      isDisabled={submittingId !== null}
                      onClick={() => setConnectingId(null)}
                    />
                  </HStack>
                </VStack>
              ) : null}
            </VStack>
          );
        })}
      </VStack>
    </VStack>
  );
}
