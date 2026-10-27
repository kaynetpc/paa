/// <reference types="vitest/globals" />
import { validateIdentity, validateProfileUrl } from "./profile-form";

test("a blank email is valid and a malformed one is explained", () => {
  expect(validateIdentity("Ada", "", "Engineer")).toEqual({});
  expect(validateIdentity("Ada", "not-an-email", "").email).toContain("name@example.com");
});

test("a profile URL must be http or https", () => {
  expect(validateProfileUrl("")).toContain("Paste");
  expect(validateProfileUrl("file:///secret")).toContain("http");
  expect(validateProfileUrl("https://example.com/me")).toBe("");
});
