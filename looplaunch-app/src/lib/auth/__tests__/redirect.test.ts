import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { safeNextPath } from "../redirect";

describe("safeNextPath", () => {
  test("keeps pages of this site as they are", () => {
    for (const path of ["/", "/history", "/reset-password", "/intelligence?session=abc_123&tab=content", "/profile?calendar=ok#settings-calendar"]) {
      assert.equal(safeNextPath(path), path);
    }
  });

  test("never leads to another site, however it's written", () => {
    const tricks = [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      // Browsers drop tabs and line breaks, so these are all "//evil.example".
      "/\t/evil.example",
      "/\n/evil.example",
      "/\r/evil.example",
      "/\t\\evil.example",
      "\t//evil.example",
      // These tidy up to "//evil.example".
      "/.//evil.example",
      "/history/..//evil.example",
      "/%2e//evil.example",
      "javascript:alert(1)",
      "evil.example",
    ];
    for (const trick of tricks) {
      const path = safeNextPath(trick);
      assert.equal(new URL(path, "https://looplaunch.co").origin, "https://looplaunch.co", JSON.stringify(trick));
      assert.equal(path, "/", JSON.stringify(trick));
    }
  });

  test("missing or unreadable values use the fallback", () => {
    for (const value of [undefined, null, "", "//", "http://["]) assert.equal(safeNextPath(value, "/new"), "/new");
  });
});
