import { browser } from "wxt/browser";
import { createRoot, type Root } from "react-dom/client";
import SaveStatus from "../components/save-status";
import RecoveryToast from "@/components/recovery-toast";
import { AIStudioAdapter } from "@/adapters/aistudio";
import { GeminiAdapter } from "@/adapters/gemini";
import { LinkedInAdapter } from "@/adapters/linkedin-adapter";
import type { ChatAdapter } from "@/adapters/chat-adapter";
import { startEngine } from "@/core/engine";
import { savedToFile } from "@/core/files";
import type { SavedFile } from "@/types";
import {
  getExtensionEnabled,
  onExtensionEnabledChange,
} from "@/storage/drafts";

const adapters = [
  new AIStudioAdapter(),
  new GeminiAdapter(),
  new LinkedInAdapter(),
];

function startSocialToastWatcher(adapter: ChatAdapter): () => void {
  const recovery = adapter.recovery;
  if (!recovery) return () => {};

  let toastRoot: Root | null = null;
  let toastWrapper: HTMLDivElement | null = null;
  let shownMode: "full" | "files-only" | null = null;
  let shownFilesSig = "";
  let boxOpenedAt: number | null = null;
  let checking = false;
  const lastPostUrlKey = `ps_last_post_url:${adapter.id}`;

  const cleanupToast = () => {
    toastRoot?.unmount();
    toastRoot = null;
    toastWrapper?.remove();
    toastWrapper = null;
    shownMode = null;
    shownFilesSig = "";
  };

  const poll = setInterval(async () => {
    if (checking) return;
    checking = true;

    try {
      const draft = await browser.runtime.sendMessage({
        type: "GET_DRAFT",
        key: recovery.postDraftKey,
        payload: {},
      });
      const savedText: string = draft?.text ?? "";
      const savedFiles: SavedFile[] = (draft?.files ?? []).filter(
        (f: SavedFile) => f.kind !== "paste-text",
      );

      if (!savedText.trim() && savedFiles.length === 0) {
        cleanupToast();
        return;
      }

      const inputEl = adapter.getInput();
      const isPostBoxOpen =
        !!inputEl && adapter.draftKey() === recovery.postDraftKey;

      let nextMode: "full" | "files-only" | null = "full";

      if (isPostBoxOpen) {
        sessionStorage.setItem(lastPostUrlKey, location.href);
        boxOpenedAt ??= Date.now();

        const currentText = adapter.readText(inputEl).trim();
        const hasMedia = adapter.chipCount() > 0;

        if (currentText !== "" || hasMedia) {
          if (savedFiles.length > 0 && !hasMedia) {
            // Give engine.ts restoreFiles() a brief window before showing the files-only pill
            if (
              shownMode === "files-only" ||
              shownMode === "full" ||
              Date.now() - boxOpenedAt >= 2800
            ) {
              nextMode = "files-only";
            } else {
              return;
            }
          } else {
            nextMode = null;
          }
        } else {
          // Box is open and empty: wait ~1.8s on initial open for reload auto-restore
          if (!shownMode && Date.now() - boxOpenedAt < 1800) {
            return;
          }
          nextMode = "full";
        }
      } else {
        boxOpenedAt = null;
        nextMode = "full";
      }

      if (!nextMode) {
        cleanupToast();
        return;
      }

      const filesSig = savedFiles
        .map((f) => `${f.name}:${f.dataUrl.length}`)
        .join("|");

      if (shownMode === nextMode && shownFilesSig === filesSig) return;

      cleanupToast();
      shownMode = nextMode;
      shownFilesSig = filesSig;

      const wrapper = document.createElement("div");
      Object.assign(wrapper.style, {
        position: "fixed",
        top: "120px",
        right: "20px",
        zIndex: "2147483647",
      });

      document.body.appendChild(wrapper);
      toastWrapper = wrapper;
      toastRoot = createRoot(wrapper);

      console.log(`🎯 [Social Toast] Showing (${nextMode}) for ${adapter.id}`);

      toastRoot.render(
        <RecoveryToast
          files={savedFiles}
          filesOnly={nextMode === "files-only"}
          onRestore={async () => {
            const lastUrl = sessionStorage.getItem(lastPostUrlKey);

            // If user came from a dedicated post/sharing URL, route straight back
            if (lastUrl && lastUrl !== location.href && !recovery.openEditor) {
              cleanupToast();
              window.location.href = lastUrl;
              return;
            }

            // Try opening in-place on the current page (e.g. Feed modal)
            const targetEl = recovery.openEditor
              ? await recovery.openEditor()
              : null;

          if (targetEl) {
              if (savedFiles.length > 0 && adapter.chipCount() === 0) {
                for (const f of savedFiles) {
                  const file = await savedToFile(f);
                  const before = adapter.chipCount();
                  await adapter.attachFile(targetEl, file, async () => {
                    for (let i = 0; i < 40; i++) {
                      if (adapter.chipCount() > before) return true;
                      await new Promise((r) => setTimeout(r, 150));
                    }
                    return false;
                  });
                }
              }

              // Re-grab editor after Image Editor closes and insert text
              if (savedText.trim()) {
                for (let i = 0; i < 20; i++) {
                  const currentBox = adapter.getInput();
                  if (currentBox) {
                    adapter.setText(savedText, currentBox);
                    break;
                  }
                  await new Promise((r) => setTimeout(r, 100));
                }
              }

              cleanupToast();
              return;
            }

            // Otherwise navigate back to the post page (engine restores on load)
            cleanupToast();
            window.location.href = lastUrl || recovery.fallbackPostUrl;
          }}
          onDismiss={async () => {
            if (nextMode === "full") {
              await browser.runtime.sendMessage({
                type: "SAVE_TEXT",
                key: recovery.postDraftKey,
                payload: { text: "" },
              });
            }
            await browser.runtime.sendMessage({
              type: "SET_FILES",
              key: recovery.postDraftKey,
              payload: { files: [] },
            });
            cleanupToast();
          }}
        />,
      );
    } finally {
      checking = false;
    }
  }, 500);

  return () => {
    clearInterval(poll);
    cleanupToast();
  };
}

export default defineContentScript({
  matches: adapters.flatMap((a) => a.matches),

  async main() {
    const adapter = adapters.find((a) => a.matchesHost(location.hostname));
    if (!adapter) return;

    let mountPoint: HTMLDivElement | null = null;
    let root: Root | null = null;
    let stopEngine: ReturnType<typeof startEngine> | null = null;
    let stopToastWatcher: (() => void) | null = null;
    let isActive = false;

    const enable = () => {
      if (isActive) return;
      isActive = true;

      mountPoint = document.createElement("div");
      Object.assign(mountPoint.style, {
        position: "fixed",
        top: "70px",
        right: "20px",
        zIndex: "999999",
      });
      document.body.appendChild(mountPoint);

      root = createRoot(mountPoint);
      root.render(<SaveStatus status="saved" />);

      stopEngine = startEngine(adapter, (status) => {
        root?.render(<SaveStatus status={status} />);
      });

      if (adapter.recovery) {
        stopToastWatcher = startSocialToastWatcher(adapter);
      }

      console.log("✅ [Prompt Saver] Enabled and active.");
    };

    const disable = () => {
      if (!isActive) return;
      isActive = false;

      if (typeof stopEngine === "function") stopEngine();
      stopEngine = null;

      stopToastWatcher?.();
      stopToastWatcher = null;

      root?.unmount();
      root = null;

      mountPoint?.remove();
      mountPoint = null;

      console.log("⏸️ [Prompt Saver] Disabled.");
    };

    try {
      onExtensionEnabledChange((nextEnabled) => {
        if (nextEnabled) enable();
        else disable();
      });

      const isEnabled = await getExtensionEnabled();
      if (isEnabled) enable();
    } catch (err) {
      console.error("⚠️ Storage error:", err);
      enable();
    }
  },
});