import { ChatAdapter } from "./chat-adapter";

const POST_EDITOR_SEL = 'div.ProseMirror[componentkey="ShareBox_textEditor"]';
const COMMENT_EDITOR_SEL = 'div.ProseMirror[componentkey^="commentBox"]';
const REMOVE_SEL = '#ShareBoxpreviewCard button[aria-label="Close"]';

export class LinkedInAdapter extends ChatAdapter {
  readonly id = "linkedin";
  readonly hosts = ["linkedin.com", "www.linkedin.com"];
  readonly removeSelector = REMOVE_SEL;

  override readonly timing = {
    initDelay: 400,
    chipPoll: 150,
    afterChip: 200,
    reapplyDelay: 1000,
  };

  override readonly textSettleMs = 100;
  override readonly pollsText = true;

  override readonly recovery = {
    postDraftKey: "linkedin:post-creator",
    fallbackPostUrl: "https://www.linkedin.com/feed/?shareActive=true",
    openEditor: async () => {
      const existing = this.getInput();
      if (existing) return existing;

      const trigger =
        document.querySelector<HTMLElement>(
          "button.share-box-feed-entry__trigger",
        ) ??
        Array.from(
          document.querySelectorAll<HTMLElement>("button, [role='button']"),
        ).find((el) => el.textContent?.trim().toLowerCase() === "start a post");

      if (!trigger) return null;
      trigger.click();

      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const el = this.getInput();
        if (el) {
          await new Promise((r) => setTimeout(r, 300));
          return el;
        }
      }
      return null;
    },
  };

  getInput(): HTMLElement | null {
    const active = document.activeElement;
    if (active && this.isInput(active)) {
      return active as HTMLElement;
    }
    return document.querySelector<HTMLElement>(POST_EDITOR_SEL);
  }

  isInput(t: EventTarget | null): boolean {
    return (
      t instanceof Element &&
      !!t.closest(`${POST_EDITOR_SEL}, ${COMMENT_EDITOR_SEL}`)
    );
  }

  readText(el: HTMLElement): string {
    const text = el.innerText || "";
    return text.trim() === "" ? "" : text;
  }

  getText(): string {
    const el = this.getInput();
    return el ? this.readText(el) : "";
  }

  setText(text: string, targetEl?: HTMLElement): void {
    const el = targetEl ?? this.getInput();
    if (!el) return;

    el.focus();
    document.execCommand("selectAll", false);
    document.execCommand("insertText", false, text);

    if (this.readText(el).trim() === "" && text.trim() !== "") {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      el.focus();
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  }

  chipCount(): number {
    return document.querySelectorAll(REMOVE_SEL).length;
  }

  override async readAttachedFiles(): Promise<File[]> {
    const mediaEls = document.querySelectorAll<
      HTMLImageElement | HTMLVideoElement
    >(
      '#ShareBoxpreviewCard img[src^="blob:"], #ShareBoxpreviewCard video[src^="blob:"]',
    );
    const files: File[] = [];
    let idx = 0;

    for (const el of mediaEls) {
      try {
        const res = await fetch(el.src);
        const blob = await res.blob();
        const ext = blob.type.split("/")[1]?.split(";")[0] || "bin";
        files.push(
          new File([blob], `linkedin-media-${++idx}.${ext}`, {
            type: blob.type || "application/octet-stream",
          }),
        );
      } catch (err) {
        console.warn("⚠️ [LinkedIn] Failed to read blob preview:", err);
      }
    }
    return files;
  }

  override async attachFile(
    _input: HTMLElement,
    file: File,
    waitForChip: () => Promise<boolean>,
  ): Promise<boolean> {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

    const requestId = `${Date.now()}-${Math.random()}`;

    const bridged = await new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => {
        window.removeEventListener("ps-linkedin-attach-done", onDone);
        resolve(false);
      }, 6000);

      const onDone = (e: Event) => {
        const detail = (e as CustomEvent).detail;
        if (detail?.requestId !== requestId) return;
        clearTimeout(timeout);
        window.removeEventListener("ps-linkedin-attach-done", onDone);
        resolve(!!detail.ok);
      };

      window.addEventListener("ps-linkedin-attach-done", onDone);
      window.dispatchEvent(
        new CustomEvent("ps-linkedin-attach-file", {
          detail: {
            requestId,
            dataUrl,
            name: file.name,
            type: file.type,
          },
        }),
      );
    });

    if (!bridged) {
      console.warn("❌ [LinkedIn] Media bridge failed for:", file.name);
      return false;
    }

    const ok = await waitForChip();
    if (ok) console.log("✅ [LinkedIn] File attached via Media editor!");
    return ok;
  }

  draftKey(): string {
    const activeInput = this.getInput();
    const componentKey = activeInput?.getAttribute("componentkey");

    if (componentKey && componentKey.startsWith("commentBox")) {
      return `linkedin:${componentKey}`;
    }

    return "linkedin:post-creator";
  }

  isSendControl(el: Element): boolean {
    const text = el.textContent?.trim().toLowerCase();
    return text === "post" || text === "comment" || text === "send";
  }
}
