import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { vaultTree } from "./vault-tree";
import { VaultTree } from "./VaultTree";

const nodes = vaultTree([
  { folder: "outputs", n: 6 },
  { folder: "outputs/decks", n: 2 },
  { folder: "sources", n: 2 },
  { folder: "sources/zain", n: 1 },
]);
const html = (current: string | null, capped = false) =>
  renderToStaticMarkup(
    <VaultTree
      nodes={nodes}
      current={current}
      capped={capped}
      onFolder={() => {}}
    />,
  );

describe("VaultTree", () => {
  it("shows the Vault heading, each folder with its count, outputs open and sources closed", () => {
    const out = html(null);
    expect(out).toContain(">Vault</h2>");
    expect(out).toMatch(/outputs<\/span> <span[^>]*>6</);
    expect(out).toMatch(/decks<\/span> <span[^>]*>2</);
    expect(out).not.toContain("zain");
    expect(out).toContain('aria-expanded="true"');
    expect(out).toContain('aria-expanded="false"');
  });

  it("opens the branch of the chosen folder and marks it pressed", () => {
    const out = html("sources/zain");
    expect(out).toMatch(/aria-pressed="true"[^>]*><span[^>]*>zain</);
  });

  it("says quietly when the database held back more folders", () => {
    expect(html(null)).not.toContain("More folders not shown");
    expect(html(null, true)).toContain("More folders not shown");
  });

  it("draws nothing without vault folders", () => {
    expect(
      renderToStaticMarkup(
        <VaultTree
          nodes={[]}
          current={null}
          capped={false}
          onFolder={() => {}}
        />,
      ),
    ).toBe("");
  });
});
