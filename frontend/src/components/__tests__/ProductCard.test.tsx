import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProductCard, type Product } from "../ProductCard";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "prod-1",
    store: "ryk",
    brand: "Ray-Ban",
    model_name: "Aviator Classic",
    category: "Lentes de Sol",
    url: "https://www.ryk.cl/aviator-classic",
    image_url: "https://www.ryk.cl/images/aviator.jpg",
    current_price_normal: 100000,
    current_price_discount: 80000,
    current_in_stock: true,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("ProductCard", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders fallback brand placeholder when image_url is missing or whitespace", () => {
    const { rerender } = render(
      <ProductCard product={makeProduct({ image_url: undefined })} onViewHistory={vi.fn()} />
    );
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getAllByText("Ray-Ban").length).toBeGreaterThanOrEqual(2);

    rerender(
      <ProductCard product={makeProduct({ image_url: "   " })} onViewHistory={vi.fn()} />
    );
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("switches to fallback placeholder when image fails to load", () => {
    render(
      <ProductCard product={makeProduct()} onViewHistory={vi.fn()} />
    );
    const img = screen.getByRole("img", { name: "Aviator Classic" });
    fireEvent.error(img);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getAllByText("Ray-Ban").length).toBeGreaterThanOrEqual(2);
  });

  it("resolves protocol-relative and store-relative image URLs", () => {
    const { rerender } = render(
      <ProductCard
        product={makeProduct({ image_url: "//cdn.example.com/pic.jpg" })}
        onViewHistory={vi.fn()}
      />
    );
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://cdn.example.com/pic.jpg");

    rerender(
      <ProductCard
        product={makeProduct({ store: "ryk", image_url: "/media/lens.jpg" })}
        onViewHistory={vi.fn()}
      />
    );
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://www.ryk.cl/media/lens.jpg");
  });

  it("shows discount badge, strikethrough normal price, and savings for valid discount", () => {
    render(<ProductCard product={makeProduct()} onViewHistory={vi.fn()} />);
    expect(screen.getByText("-20%")).toBeInTheDocument();
    expect(screen.getByText("$80.000 CLP")).toBeInTheDocument();
    expect(screen.getByText("$100.000 CLP")).toHaveClass("line-through");
    expect(screen.getByText("Ahorras $20.000 CLP")).toBeInTheDocument();
  });

  it("hides discount badge and savings when discount >= normal price", () => {
    const { rerender } = render(
      <ProductCard
        product={makeProduct({ current_price_normal: 100000, current_price_discount: 100000 })}
        onViewHistory={vi.fn()}
      />
    );
    expect(screen.queryByText(/-\d+%/)).toBeNull();
    expect(screen.queryByText(/Ahorras/)).toBeNull();

    rerender(
      <ProductCard
        product={makeProduct({ current_price_normal: 100000, current_price_discount: 120000 })}
        onViewHistory={vi.fn()}
      />
    );
    expect(screen.queryByText(/-\d+%/)).toBeNull();
    expect(screen.queryByText(/Ahorras/)).toBeNull();
    expect(screen.getByText("$120.000 CLP")).toBeInTheDocument();
  });

  it("shows Precio a consultar when both prices are null or missing", () => {
    render(
      <ProductCard
        product={makeProduct({
          current_price_normal: undefined,
          current_price_discount: undefined,
        })}
        onViewHistory={vi.fn()}
      />
    );
    expect(screen.getByText("Precio a consultar")).toBeInTheDocument();
    expect(screen.queryByText(/-\d+%/)).toBeNull();
    expect(screen.queryByText(/Ahorras/)).toBeNull();
  });

  it("renders out-of-stock state with disabled Agotado button and no store link", () => {
    render(
      <ProductCard
        product={makeProduct({ current_in_stock: false })}
        onViewHistory={vi.fn()}
      />
    );
    expect(screen.getByText("Sin stock")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Agotado" });
    expect(button).toBeDisabled();
    expect(screen.queryByRole("link", { name: /Ver en tienda/i })).toBeNull();
    expect(screen.getByRole("img")).toHaveClass("grayscale");
  });

  it("renders unknown store id without crashing", () => {
    render(
      <ProductCard
        product={makeProduct({ store: "optica_desconocida" })}
        onViewHistory={vi.fn()}
      />
    );
    expect(screen.getByText("optica_desconocida")).toBeInTheDocument();
  });

  it("keeps very long model name clamped with line-clamp-2", () => {
    const longName = "Modelo Ultra Largo Con Polarizado Especial Anti Reflejo Edición Limitada ".repeat(4).trim();
    render(
      <ProductCard product={makeProduct({ model_name: longName })} onViewHistory={vi.fn()} />
    );
    const titleButton = screen.getByRole("button", { name: longName });
    expect(titleButton).toHaveClass("line-clamp-2");
  });

  it("activates onViewHistory once on history button click and keyboard Enter without bubbling", () => {
    const onViewHistory = vi.fn();
    render(<ProductCard product={makeProduct()} onViewHistory={onViewHistory} />);

    const historyBtn = screen.getByRole("button", {
      name: /Ver historial de precios de Aviator Classic/i,
    });
    fireEvent.click(historyBtn);
    expect(onViewHistory).toHaveBeenCalledTimes(1);
    expect(onViewHistory).toHaveBeenCalledWith("prod-1");

    onViewHistory.mockClear();
    const modelBtn = screen.getByRole("button", { name: "Aviator Classic" });
    modelBtn.focus();
    fireEvent.keyDown(modelBtn, { key: "Enter" });
    fireEvent.click(modelBtn);
    expect(onViewHistory).toHaveBeenCalledTimes(1);
    expect(onViewHistory).toHaveBeenCalledWith("prod-1");
  });

  it("does not trigger onViewHistory when clicking the store link", () => {
    const onViewHistory = vi.fn();
    render(<ProductCard product={makeProduct()} onViewHistory={onViewHistory} />);

    const storeLink = screen.getByRole("link", { name: /Ver en tienda/i });
    expect(storeLink).toHaveAttribute("target", "_blank");
    expect(storeLink).toHaveAttribute("rel", "noopener noreferrer");

    fireEvent.click(storeLink);
    expect(onViewHistory).not.toHaveBeenCalled();
  });
});
