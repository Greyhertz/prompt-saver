export default defineContentScript({
  matches: ["https://www.linkedin.com/*", "https://linkedin.com/*"],
  world: "MAIN",

  main() {
    const REQ_EVENT = "ps-linkedin-attach-file";
    const RES_EVENT = "ps-linkedin-attach-done";

    function dataUrlToFile(dataUrl: string, name: string, type: string): File {
      const [header, b64] = dataUrl.split(",");
      if (!header || !b64) throw new Error("Invalid data URL");
      const mime =
        header.match(/:(.*?);/)?.[1] || type || "application/octet-stream";
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new File([bytes], name, { type: mime });
    }

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    window.addEventListener(REQ_EVENT, async (ev: Event) => {
      const { requestId, dataUrl, name, type } = (ev as CustomEvent).detail as {
        requestId: string;
        dataUrl: string;
        name: string;
        type: string;
      };

      const reply = (ok: boolean) =>
        window.dispatchEvent(
          new CustomEvent(RES_EVENT, { detail: { requestId, ok } }),
        );

      const mediaBtn = document.querySelector<HTMLElement>(
        'button[aria-label="Media"]',
      );
      if (!mediaBtn) {
        reply(false);
        return;
      }

      const file = dataUrlToFile(dataUrl, name, type);
      const dt = new DataTransfer();
      dt.items.add(file);

      const origClick = HTMLInputElement.prototype.click;
      let intercepted = false;

      const restoreHook = () => {
        if (HTMLInputElement.prototype.click === hookedClick) {
          HTMLInputElement.prototype.click = origClick;
        }
      };

      function hookedClick(this: HTMLInputElement) {
        if (this.type === "file") {
          intercepted = true;
          restoreHook();
          this.files = dt.files;
          this.dispatchEvent(new Event("input", { bubbles: true }));
          this.dispatchEvent(new Event("change", { bubbles: true }));
          return;
        }
        return origClick.apply(this, arguments as unknown as []);
      }

      HTMLInputElement.prototype.click = hookedClick;
      setTimeout(restoreHook, 2000);

      mediaBtn.click();

      if (!intercepted) {
        // Wait briefly in case click happens on next tick
        for (let i = 0; i < 10 && !intercepted; i++) await sleep(50);
      }

      if (!intercepted) {
        restoreHook();
        reply(false);
        return;
      }

      // Wait for the Image Editor preview inside <dialog> to load, then click enabled "Next"
      const dialog =
        document.querySelector('dialog[data-testid="dialog"][open]') ??
        document;

      for (let i = 0; i < 40; i++) {
        await sleep(100);
        const hasPreview = !!dialog.querySelector('img[alt="Image Preview"]');
        if (!hasPreview) continue;

        const nextBtn = Array.from(
          dialog.querySelectorAll<HTMLButtonElement>("button"),
        ).find((b) => {
          const txt = b.textContent?.trim().toLowerCase();
          return (txt === "next" || txt === "done") && !b.disabled;
        });

        if (nextBtn) {
          await sleep(100);
          nextBtn.click();
          reply(true);
          return;
        }
      }

      reply(false);
    });
  },
});