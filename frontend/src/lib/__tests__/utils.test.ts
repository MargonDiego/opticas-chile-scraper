import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatCLP, formatPriceFreshness } from "../utils";

describe("formatCLP", () => {
  it("returns Consultar for null and undefined", () => {
    expect(formatCLP(null)).toBe("Consultar");
    expect(formatCLP(undefined)).toBe("Consultar");
  });

  it("returns Consultar for NaN and non-finite numbers", () => {
    expect(formatCLP(Number.NaN)).toBe("Consultar");
    expect(formatCLP(Number.POSITIVE_INFINITY)).toBe("Consultar");
    expect(formatCLP(Number.NEGATIVE_INFINITY)).toBe("Consultar");
  });

  it("formats zero", () => {
    expect(formatCLP(0)).toBe("$0 CLP");
  });

  it("formats positive integers with Chilean thousands separator", () => {
    expect(formatCLP(89990)).toBe("$89.990 CLP");
  });

  it("formats negative numbers without dropping the sign", () => {
    const result = formatCLP(-15000);
    expect(result).toContain("-15.000");
    expect(result).toContain("CLP");
  });

  it("formats huge amounts cleanly", () => {
    expect(formatCLP(1_234_567_890)).toBe("$1.234.567.890 CLP");
  });

  it("formats decimal amounts with CLP suffix", () => {
    const result = formatCLP(19990.5);
    expect(result).toContain("19.990");
    expect(result).toContain("CLP");
  });
});

describe("formatPriceFreshness", () => {
  const NOW = new Date("2026-06-15T12:00:00.000Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns null for null, undefined, empty string, and invalid ISO dates", () => {
    expect(formatPriceFreshness(null)).toBeNull();
    expect(formatPriceFreshness(undefined)).toBeNull();
    expect(formatPriceFreshness("")).toBeNull();
    expect(formatPriceFreshness("not-a-date")).toBeNull();
    expect(formatPriceFreshness("2026-99-99T00:00:00Z")).toBeNull();
  });

  it("handles future dates as non-stale", () => {
    const fiveMinutesAhead = new Date(NOW.getTime() + 5 * 60 * 1000).toISOString();
    expect(formatPriceFreshness(fiveMinutesAhead)).toEqual({
      label: "Actualizado hace menos de 1 h",
      isStale: false,
    });

    const twoDaysAhead = new Date(NOW.getTime() + 48 * 60 * 60 * 1000).toISOString();
    const result = formatPriceFreshness(twoDaysAhead);
    expect(result).not.toBeNull();
    expect(result?.isStale).toBe(false);
  });

  it("treats equivalent instants across timezones identically", () => {
    // 2026-06-15T10:00:00Z === 2026-06-15T06:00:00-04:00 (2h before NOW)
    const utcResult = formatPriceFreshness("2026-06-15T10:00:00.000Z");
    const offsetResult = formatPriceFreshness("2026-06-15T06:00:00.000-04:00");
    expect(utcResult).toEqual({
      label: "Actualizado hace 2 h",
      isStale: false,
    });
    expect(offsetResult).toEqual(utcResult);
  });

  it("respects exact 48h stale threshold boundary", () => {
    const exact48h = new Date(NOW.getTime() - 48 * 60 * 60 * 1000).toISOString();
    expect(formatPriceFreshness(exact48h)).toEqual({
      label: "Actualizado hace 2 días",
      isStale: false,
    });

    const over48h = new Date(NOW.getTime() - (48 * 60 * 60 * 1000 + 1)).toISOString();
    expect(formatPriceFreshness(over48h)).toEqual({
      label: "Actualizado hace 2 días",
      isStale: true,
    });
  });

  it("formats less than 1 hour, hours, yesterday, days, and older dates", () => {
    const thirtyMinAgo = new Date(NOW.getTime() - 30 * 60 * 1000).toISOString();
    expect(formatPriceFreshness(thirtyMinAgo)).toEqual({
      label: "Actualizado hace menos de 1 h",
      isStale: false,
    });

    const fiveHoursAgo = new Date(NOW.getTime() - 5 * 60 * 60 * 1000).toISOString();
    expect(formatPriceFreshness(fiveHoursAgo)).toEqual({
      label: "Actualizado hace 5 h",
      isStale: false,
    });

    const twentyFourHoursAgo = new Date(NOW.getTime() - 24 * 60 * 60 * 1000).toISOString();
    expect(formatPriceFreshness(twentyFourHoursAgo)).toEqual({
      label: "Actualizado ayer",
      isStale: false,
    });

    const tenDaysAgo = new Date(NOW.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const older = formatPriceFreshness(tenDaysAgo);
    expect(older?.isStale).toBe(true);
    expect(older?.label).toMatch(/^Actualizado el /);
  });
});
