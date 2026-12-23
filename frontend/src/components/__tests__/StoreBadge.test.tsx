import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { StoreBadge } from "../StoreBadge";

describe("StoreBadge", () => {
  afterEach(() => {
    cleanup();
  });

  it.each([
    ["gmo", "GMO", "bg-[var(--store-gmo)]"],
    ["place_vendome", "Place Vendôme", "bg-[var(--store-vendome)]"],
    ["ryk", "Rotter & Krauss", "bg-[var(--store-rk)]"],
    ["schilling", "Schilling", "bg-[var(--store-schilling)]"],
    ["econopticas", "Econópticas", "bg-[var(--store-econopticas)]"],
    ["karun", "Karün", "bg-[var(--store-karun)]"],
    ["lentesplus", "Lentesplus", "bg-[var(--store-lentesplus)]"],
  ])("renders known store %s with label %s and dot class %s", (id, label, dotClass) => {
    const { container } = render(<StoreBadge store={id} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot).not.toBeNull();
    expect(dot).toHaveClass(dotClass);
  });

  it("matches known store ids case-insensitively", () => {
    const { container } = render(<StoreBadge store="PLACE_VENDOME" />);
    expect(screen.getByText("Place Vendôme")).toBeInTheDocument();
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot).toHaveClass("bg-[var(--store-vendome)]");
  });

  it("falls back to raw store id and unknown dot token for unknown stores", () => {
    const { container } = render(<StoreBadge store="optica_desconocida" />);
    expect(screen.getByText("optica_desconocida")).toBeInTheDocument();
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot).not.toBeNull();
    expect(dot).toHaveClass("bg-[var(--store-unknown)]");
  });
});
