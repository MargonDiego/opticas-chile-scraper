import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, act } from "@testing-library/react";
import { AdvisorChatWidget } from "../AdvisorChatWidget";

function makeStreamResponse(chunks: Array<Uint8Array | string>, headers?: Record<string, string>) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      ...headers,
    },
  });
}

function openWidget() {
  fireEvent.click(screen.getByRole("button", { name: "Abrir el asesor óptico" }));
}

function submitMessage(text: string) {
  const input = screen.getByLabelText("Mensaje para el asesor óptico");
  fireEvent.change(input, { target: { value: text } });
  const form = input.closest("form")!;
  fireEvent.submit(form);
}

describe("AdvisorChatWidget", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    });
    Element.prototype.scrollIntoView = vi.fn();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    fetchMock.mockReset();
  });

  it("shows error state and re-enables input on non-ok HTTP response", async () => {
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("Ray-Ban");

    const matches = await screen.findAllByText(/No pudimos conectar con el catálogo/i);
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText("Mensaje para el asesor óptico")).not.toBeDisabled();
  });

  it("shows error state on null body with text/event-stream content-type", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    );
    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("Oakley");

    const matches = await screen.findAllByText(/No pudimos conectar con el catálogo/i);
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText("Mensaje para el asesor óptico")).not.toBeDisabled();
  });

  it("renders JSON fallback response when content-type is application/json", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          response: "Aquí tienes una opción clásica.",
          relevant_products: [
            {
              id: "p1",
              store: "gmo",
              brand: "Ray-Ban",
              model_name: "Wayfarer",
              category: "sol",
              url: "https://www.gmo.cl/wayfarer",
              current_price_normal: 90000,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("busco clásicos");

    const matches = await screen.findAllByText("Aquí tienes una opción clásica.");
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Wayfarer")).toBeInTheDocument();
  });

  it("shows error state when fetch rejects with a network error", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("Lentes de sol");

    const matches = await screen.findAllByText(/No pudimos conectar con el catálogo/i);
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText("Mensaje para el asesor óptico")).not.toBeDisabled();
  });

  it("handles chunk boundaries splitting both a multi-byte UTF-8 character and an SSE event", async () => {
    const encoder = new TextEncoder();
    // Split the 2-byte UTF-8 char "ó" (0xC3 0xB3) across two separate chunks
    const oFirstByte = new Uint8Array([0xc3]);
    const oSecondByte = new Uint8Array([0xb3]);
    const part3 = encoder.encode('ta\ndata: {"text":" económica"}\n\n');
    const part4 = encoder.encode('event: done\ndata: {}\n\n');

    fetchMock.mockResolvedValueOnce(
      makeStreamResponse([
        'event: delta\ndata: {"text":"Opci',
        oFirstByte,
        oSecondByte,
        'n"}\n\nevent: del',
        part3,
        part4,
      ])
    );

    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("baratos");

    const matches = await screen.findAllByText("Opción económica");
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it("ignores malformed SSE events and completes cleanly on subsequent valid events", async () => {
    fetchMock.mockResolvedValueOnce(
      makeStreamResponse([
        "event: delta\ndata: {not valid json}\n\n",
        "event: orphan\nno-data-line-here\n\n",
        'event: delta\ndata: {"text":"Respuesta válida"}\n\n',
        'event: done\ndata: {"message":"Respuesta válida final"}\n\n',
      ])
    );

    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("test");

    const matches = await screen.findAllByText("Respuesta válida final");
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it("displays server error event detail and stops loading", async () => {
    fetchMock.mockResolvedValueOnce(
      makeStreamResponse([
        'event: error\ndata: {"detail":"Límite de consultas alcanzado."}\n\n',
      ])
    );

    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("hola");

    const matches = await screen.findAllByText("Límite de consultas alcanzado.");
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText("Mensaje para el asesor óptico")).not.toBeDisabled();
  });

  it("aborts an in-flight stream when the widget is closed mid-stream and leaves no stuck loading state", async () => {
    let capturedSignal: AbortSignal | undefined;
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const encoder = new TextEncoder();

    fetchMock.mockImplementationOnce((_input, init) => {
      capturedSignal = init?.signal as AbortSignal;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        })
      );
    });

    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage("consulta larga");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    // Close the widget while the stream is still open
    fireEvent.click(screen.getByRole("button", { name: "Cerrar el asesor óptico" }));

    expect(capturedSignal?.aborted).toBe(true);

    // Even if a late chunk arrives, it must not update the closed widget
    await act(async () => {
      try {
        streamController?.enqueue(
          encoder.encode('event: done\ndata: {"message":"RESPUESTA TARDÍA"}\n\n')
        );
        streamController?.close();
      } catch {
        // stream may already be cancelled/closed
      }
      await Promise.resolve();
    });

    expect(screen.queryByText("RESPUESTA TARDÍA")).toBeNull();
    expect(screen.getByLabelText("Mensaje para el asesor óptico")).not.toBeDisabled();
  });

  it("ignores empty or whitespace-only messages without calling fetch", () => {
    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();

    const submitBtn = screen.getByRole("button", { name: "Enviar mensaje" });
    expect(submitBtn).toBeDisabled();

    submitMessage("    \t\n  ");
    expect(submitBtn).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores double submit while a stream is in flight", async () => {
    let resolveFetch!: (res: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })
    );

    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();

    const input = screen.getByLabelText("Mensaje para el asesor óptico");
    const form = input.closest("form")!;

    fireEvent.change(input, { target: { value: "primera" } });
    fireEvent.submit(form);
    fireEvent.change(input, { target: { value: "segunda" } });
    fireEvent.submit(form);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(
      makeStreamResponse(['event: done\ndata: {"message":"listo"}\n\n'])
    );
    const matches = await screen.findAllByText("listo");
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it("sends a very long message intact in the request body", async () => {
    const longMessage = "Ray-Ban ".repeat(600).trim();
    fetchMock.mockResolvedValueOnce(
      makeStreamResponse(['event: done\ndata: {"message":"ok"}\n\n'])
    );

    render(<AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />);
    openWidget();
    submitMessage(longMessage);

    await screen.findAllByText("ok");
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    expect(body.message).toBe(longMessage);
  });

  it("clears the input focus timer on unmount", () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <AdvisorChatWidget apiBaseUrl="https://api.test" apiKey="secret" />
    );
    openWidget();

    const input = screen.getByLabelText("Mensaje para el asesor óptico");
    const focusSpy = vi.spyOn(input, "focus");

    unmount();
    vi.advanceTimersByTime(300);

    expect(focusSpy).not.toHaveBeenCalled();
  });
});
