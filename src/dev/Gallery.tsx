import { useEffect, useState } from "react";
import { applyAppearance } from "../lib/appearance";
import { Banner } from "../ui/Banner";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Checkbox } from "../ui/Checkbox";
import { Chip } from "../ui/Chip";
import { ConfirmInline } from "../ui/ConfirmInline";
import { EmptyState } from "../ui/EmptyState";
import { Field } from "../ui/Field";
import { IconButton } from "../ui/IconButton";
import { Listbox } from "../ui/Listbox";
import { ListRow } from "../ui/ListRow";
import { Menu } from "../ui/Menu";
import { Segmented } from "../ui/Segmented";
import { Skeleton } from "../ui/Skeleton";
import { Switch } from "../ui/Switch";
import { Toast } from "../ui/Toast";
import { Tooltip } from "../ui/Tooltip";
import { IconSettings } from "../windows/icons";

export function Gallery() {
  useEffect(() => {
    applyAppearance("system");
  }, []);
  const [value, setValue] = useState("one");
  const [on, setOn] = useState(true);
  const [checked, setChecked] = useState(false);
  const [mode, setMode] = useState("light");
  const [toast, setToast] = useState(true);

  return (
    <main className="paa-shell h-full overflow-auto p-4" data-paa-gallery="true">
      <h2>Component gallery</h2>
      <p className="paa-meta mb-4">Dev only. This screen is not in a release build.</p>
      <div className="flex flex-col gap-4">
        <Card title="Buttons">
          <div className="flex flex-wrap gap-2">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="quiet">Quiet</Button>
            <Button variant="danger">Danger</Button>
            <Button disabled>Disabled</Button>
            <Button busy>Saving…</Button>
            <IconButton label="Settings">
              <IconSettings />
            </IconButton>
            <Tooltip label="Shown on hover and focus">
              <button type="button" className="paa-btn paa-btn-secondary">
                Tooltip
              </button>
            </Tooltip>
          </div>
        </Card>
        <Card title="Field">
          <Field label="Name" hint="Shown on this computer." />
          <Field label="Email" error="Enter an email." defaultValue="bad" />
          <Field label="Notes" multiline />
        </Card>
        <Card title="Banners">
          <Banner tone="info" title="Info">A note.</Banner>
          <Banner tone="success">Saved.</Banner>
          <Banner tone="warning" title="Check this">Something needs a look.</Banner>
          <Banner tone="danger" title="Could not save">Try again.</Banner>
        </Card>
        <Card title="Choices">
          <Switch checked={on} label="Use PAA profile" onChange={setOn} />
          <Checkbox checked={checked} label="Remember this" onChange={setChecked} />
          <Segmented
            label="Appearance"
            value={mode}
            options={[
              { id: "system", label: "System" },
              { id: "light", label: "Light" },
              { id: "dark", label: "Dark" },
            ]}
            onChange={setMode}
          />
          <Listbox
            label="Model"
            value={value}
            options={[
              { id: "one", label: "One" },
              { id: "two", label: "Two" },
            ]}
            onChange={setValue}
          />
          <Menu
            label="More"
            items={[
              { id: "hide", label: "Hide", onSelect: () => undefined },
              { id: "quit", label: "Quit", onSelect: () => undefined },
            ]}
          />
        </Card>
        <Card title="Rows">
          <Chip>Profile on</Chip>
          <ListRow title="New conversation" meta="Profile on · Claude" />
          <EmptyState message="No conversations yet" action={<Button>New chat</Button>} />
          <Skeleton className="h-8 w-40" />
          <ConfirmInline
            message="Remove this key?"
            confirmLabel="Remove"
            danger
            onConfirm={() => undefined}
            onCancel={() => undefined}
          />
          {toast && <Toast message="Saved." onClose={() => setToast(false)} />}
        </Card>
      </div>
    </main>
  );
}
