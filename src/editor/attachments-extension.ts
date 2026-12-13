import {
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";
import { findMarkdownAttachments } from "./attachments-editor";

export const setAttachmentsPagePath = StateEffect.define<string>();

class AttachmentChipWidget extends WidgetType {
  private readonly repoPath: string;
  private readonly fileName: string;
  private readonly label: string;
  private readonly onOpenAttachment: (repoPath: string, fileName: string) => void;

  constructor(
    repoPath: string,
    fileName: string,
    label: string,
    onOpenAttachment: (repoPath: string, fileName: string) => void,
  ) {
    super();
    this.repoPath = repoPath;
    this.fileName = fileName;
    this.label = label;
    this.onOpenAttachment = onOpenAttachment;
  }

  eq(other: AttachmentChipWidget): boolean {
    return (
      other.repoPath === this.repoPath &&
      other.fileName === this.fileName &&
      other.label === this.label
    );
  }

  toDOM(): HTMLElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cm-attachment-chip";
    btn.title = this.fileName;
    btn.setAttribute("aria-label", `Open attachment ${this.label || this.fileName}`);

    const icon = document.createElement("span");
    icon.className = "cm-attachment-chip-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "📎";

    const text = document.createElement("span");
    text.className = "cm-attachment-chip-label";
    text.textContent = this.label || this.fileName;

    btn.appendChild(icon);
    btn.appendChild(text);

    // Prevent editor focus / soft keyboard on tap while opening the attachment cleanly
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onOpenAttachment(this.repoPath, this.fileName);
    });

    return btn;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

interface AttachmentsFieldState {
  pagePath: string;
  decos: DecorationSet;
}

function buildAttachmentDecorations(
  docText: string,
  selFrom: number,
  selTo: number,
  pagePath: string,
  onOpenAttachment: (repoPath: string, fileName: string) => void,
): DecorationSet {
  if (!pagePath) return Decoration.none;
  const attachments = findMarkdownAttachments(docText, pagePath);
  if (attachments.length === 0) return Decoration.none;

  const ranges: Range<Decoration>[] = [];
  for (const att of attachments) {
    const cursorOutside = selTo < att.from || selFrom > att.to;
    if (!cursorOutside) continue;
    ranges.push(
      Decoration.replace({
        widget: new AttachmentChipWidget(
          att.repoPath,
          att.fileName,
          att.label,
          onOpenAttachment,
        ),
      }).range(att.from, att.to),
    );
  }

  return Decoration.set(ranges, true);
}

/** CodeMirror 6 extension that renders local `.assets/` links as clickable chips when the cursor is outside them. */
export function attachmentsExtension(
  initialPagePath: string,
  onOpenAttachment: (repoPath: string, fileName: string) => void,
): Extension {
  const field = StateField.define<AttachmentsFieldState>({
    create(state) {
      const sel = state.selection.main;
      return {
        pagePath: initialPagePath,
        decos: buildAttachmentDecorations(
          state.doc.toString(),
          sel.from,
          sel.to,
          initialPagePath,
          onOpenAttachment,
        ),
      };
    },
    update(value, tr) {
      let pagePath = value.pagePath;
      let pathChanged = false;
      for (const eff of tr.effects) {
        if (eff.is(setAttachmentsPagePath)) {
          pagePath = eff.value;
          pathChanged = true;
        }
      }
      if (!tr.docChanged && !tr.selection && !pathChanged) {
        return value;
      }
      const sel = tr.state.selection.main;
      return {
        pagePath,
        decos: buildAttachmentDecorations(
          tr.state.doc.toString(),
          sel.from,
          sel.to,
          pagePath,
          onOpenAttachment,
        ),
      };
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
  });

  return [field];
}
