/// <reference types="vitest/globals" />
// @vitest-environment happy-dom
import axe from "axe-core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Banner } from "./Banner";
import { Button } from "./Button";
import { Field } from "./Field";

test("shared controls have no serious accessibility violations", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <div>
        <Button>Save</Button>
        <Button disabled>Wait</Button>
        <Field label="Name" hint="On this computer." />
        <Field label="Email" error="Enter an email." />
        <Banner tone="danger" title="Could not save">
          Try again.
        </Banner>
        <Banner tone="success">Saved.</Banner>
      </div>,
    );
  });
  const results = await axe.run(host, {
    rules: { "color-contrast": { enabled: false } },
  });
  const serious = results.violations.filter(
    (item) => item.impact === "serious" || item.impact === "critical",
  );
  expect(serious.map((item) => item.id)).toEqual([]);
  root.unmount();
});
