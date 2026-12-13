import { useState } from "react";
import { AppShell } from "@astryxdesign/core/AppShell";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { SideNav, SideNavItem } from "@astryxdesign/core/SideNav";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Stack";
import ProvidersPage from "./ProvidersPage.tsx";
import ModelsPage from "./ModelsPage.tsx";
import { ChevronLeftIcon, ChipIcon, SparkleIcon } from "./icons.tsx";

type SettingsTab = "providers" | "models";

/**
 * Halaman Pengaturan penuh ala Preferences OpenCode Desktop (milestone 17–18,
 * ADR-017/ADR-018): nav kiri + konten. Halaman yang ada sekarang Providers
 * dan Models — keduanya permukaan langsung dari mekanisme SDK
 * (integration/credential, config patch & disabled). Item nav lain
 * ditambah saat halaman dan mekanisme SDK di baliknya sudah dipetakan.
 */
export default function SettingsPage({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<SettingsTab>("providers");

  return (
    <AppShell
      contentPadding={0}
      sideNav={
        <SideNav
          aria-label="Pengaturan"
          header={
            <VStack gap={2}>
              <Button
                label="Kembali ke aplikasi"
                variant="ghost"
                size="sm"
                icon={<Icon icon={ChevronLeftIcon} />}
                onClick={onBack}
              />
              <VStack gap={0.5}>
                <Heading level={2}>Pengaturan</Heading>
                <Text type="supporting" color="secondary">
                  Preferences
                </Text>
              </VStack>
            </VStack>
          }
        >
          <SideNavItem
            label="Providers"
            icon={ChipIcon}
            isSelected={tab === "providers"}
            onClick={() => setTab("providers")}
          />
          <SideNavItem
            label="Models"
            icon={SparkleIcon}
            isSelected={tab === "models"}
            onClick={() => setTab("models")}
          />
        </SideNav>
      }
    >
      <Layout
        height="fill"
        contentWidth={768}
        content={
          <LayoutContent padding={6} label={tab === "providers" ? "Providers" : "Models"}>
            {tab === "providers" ? <ProvidersPage /> : <ModelsPage />}
          </LayoutContent>
        }
      />
    </AppShell>
  );
}
