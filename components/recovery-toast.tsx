import React from "react";
import type { SavedFile } from "@/types";

interface RecoveryToastProps {
  files?: SavedFile[];
  filesOnly?: boolean;
  onRestore: () => void;
  onDismiss: () => void;
}

function dataUrlToFile(f: SavedFile): File | null {
  if (!f.dataUrl || !f.dataUrl.includes(",")) return null;
  const [header, b64] = f.dataUrl.split(",");
  if (!b64) return null;
  const mime =
    header?.match(/:(.*?);/)?.[1] || f.type || "application/octet-stream";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], f.name, { type: mime });
}

export default function RecoveryToast({
  files = [],
  filesOnly = false,
  onRestore,
  onDismiss,
}: RecoveryToastProps) {
  return (
    <div
      style={{
        background: "#242424",
        color: "#fff",
        padding: "8px 12px",
        borderRadius: "8px",
        fontSize: "12px",
        boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
        display: "flex",
        flexDirection: "column",
        gap: "6px",
        fontFamily: "Inter, sans-serif",
        whiteSpace: "nowrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <span>
          {filesOnly
            ? "📎 Drag media to post box:"
            : "✨ Unfinished draft found!"}
        </span>
        {!filesOnly && (
          <button
            onClick={onRestore}
            style={{
              background: "#0a66c2",
              color: "#fff",
              border: "none",
              padding: "4px 10px",
              borderRadius: "4px",
              cursor: "pointer",
              fontWeight: "bold",
              fontSize: "11px",
            }}
          >
            Restore
          </button>
        )}
        <button
          onClick={onDismiss}
          style={{
            background: "transparent",
            color: "#aaa",
            border: "none",
            cursor: "pointer",
            fontSize: "14px",
            padding: "0 2px",
            marginLeft: "auto",
          }}
        >
          ×
        </button>
      </div>

      {files.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          {files.map((f, i) => (
            <div
              key={`${f.name}-${i}`}
              draggable
              onDragStart={(e) => {
                const file = dataUrlToFile(f);
                if (!file) return;
                e.dataTransfer.clearData();
                e.dataTransfer.effectAllowed = "copy";
                e.dataTransfer.items.add(file);
              }}
              title="Drag onto the post box, or click ↓ to download"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                background: "#333",
                color: "#e5e7eb",
                padding: "3px 8px",
                borderRadius: "4px",
                fontSize: "11px",
                cursor: "grab",
              }}
            >
              {f.type.startsWith("image/") && f.dataUrl ? (
                <img
                  src={f.dataUrl}
                  alt={f.name}
                  draggable={false}
                  style={{
                    width: 18,
                    height: 18,
                    objectFit: "cover",
                    borderRadius: 3,
                  }}
                />
              ) : (
                <span>📎</span>
              )}
              <span
                style={{
                  maxWidth: 140,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {f.name}
              </span>
              <a
                href={f.dataUrl}
                download={f.name}
                draggable={false}
                style={{
                  color: "#60a5fa",
                  textDecoration: "none",
                  fontWeight: "bold",
                }}
              >
                ↓
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}