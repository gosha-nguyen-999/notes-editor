import {
  EditorState,
  type Extension,
  type Range,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import {
  deleteTableColumn,
  deleteTableRow,
  findTables,
  insertTableColumn,
  insertTableRow,
  renderTableCellHtml,
  serializeTable,
  updateTableCell,
  type MarkdownTable,
  type MarkdownTableData,
} from "./tables";
import { isOpen } from "./toggles";
import { toggleField } from "./toggles-extension";

export type TableMenuAction =
  | "insert-row-above"
  | "insert-row-below"
  | "delete-row"
  | "insert-col-left"
  | "insert-col-right"
  | "delete-col"
  | "delete-table";

export interface TableMenuRequest {
  tableFrom: number;
  /** Target row (`-1` for header, `0..rowCount-1` for body row, `null` when opened without a specific cell). */
  row: number | null;
  /** Target column (`0..colCount-1`, or `null` when opened without a specific cell). */
  col: number | null;
  rowCount: number;
  colCount: number;
  anchor: { x: number; y: number };
}

export interface TableUiHandlers {
  onOpenLink: (href: string) => void;
  onOpenPageLink: (target: string) => void;
  onOpenMenu?: (req: TableMenuRequest) => void;
}

export interface TableCellTarget {
  row: number;
  col: number;
  appendRow?: boolean;
}

const tableUiHandlers = new WeakMap<EditorView, TableUiHandlers>();

/** Register link, page-link, and floating menu handlers for tables inside a mounted EditorView. */
export function registerTableUiHandlers(
  view: EditorView,
  handlers: TableUiHandlers | null,
): void {
  if (handlers) {
    tableUiHandlers.set(view, handlers);
  } else {
    tableUiHandlers.delete(view);
  }
}

/** Returns all visible GFM tables in `state` (always replaced regardless of cursor position,
 *  filtering out tables enclosed inside closed `<details>` toggles). */
export function tableReplacementSpecs(state: EditorState): MarkdownTable[] {
  const tables = findTables(state.doc.toString());
  if (tables.length === 0) return tables;

  const toggleState = state.field(toggleField, false);
  if (!toggleState || toggleState.toggles.length === 0) {
    return tables;
  }

  const { toggles, peekedSummaryLines } = toggleState;
  const openFlags: boolean[] = toggles.map((t) =>
    isOpen(t, peekedSummaryLines.has(t.summaryLine)),
  );
  const hiddenByAncestor: boolean[] = new Array(toggles.length).fill(false);
  for (let i = 0; i < toggles.length; i++) {
    const p = toggles[i].parent;
    if (p !== null && (hiddenByAncestor[p] || !openFlags[p])) {
      hiddenByAncestor[i] = true;
    }
  }

  return tables.filter((table) => {
    for (let i = 0; i < toggles.length; i++) {
      if (openFlags[i] && !hiddenByAncestor[i]) continue;
      const t = toggles[i];
      if (table.startLine <= t.closeLine && table.endLine > t.summaryLine) {
        return false;
      }
    }
    return true;
  });
}

/** Computes the next cell target for Tab ("next"), Shift+Tab ("prev"), or Enter ("down").
 *  `row === -1` is the header row; `0..rowCount - 1` are body rows. */
export function nextTableCell(
  rowCount: number,
  colCount: number,
  row: number,
  col: number,
  direction: "next" | "prev" | "down",
): TableCellTarget | null {
  if (colCount <= 0) return null;

  if (direction === "next") {
    if (col + 1 < colCount) {
      return { row, col: col + 1 };
    }
    if (row + 1 < rowCount) {
      return { row: row + 1, col: 0 };
    }
    return { row: row + 1, col: 0, appendRow: true };
  }

  if (direction === "prev") {
    if (col > 0) {
      return { row, col: col - 1 };
    }
    if (row > -1) {
      return { row: row - 1, col: colCount - 1 };
    }
    return null;
  }

  if (row + 1 < rowCount) {
    return { row: row + 1, col };
  }
  return null;
}

/** Builds a minimal CodeMirror range replacement for `table`, or `null` if unchanged. */
export function tableEditChange(
  doc: string,
  table: MarkdownTable,
  nextData: MarkdownTableData,
): { from: number; to: number; insert: string } | null {
  const insert = serializeTable(nextData);
  if (doc.slice(table.from, table.to) === insert) {
    return null;
  }
  return { from: table.from, to: table.to, insert };
}

/** Pure table mutation helper for floating table menu actions (excluding `delete-table`). */
export function applyTableMenuAction(
  data: MarkdownTableData,
  action: Exclude<TableMenuAction, "delete-table">,
  row: number | null,
  col: number | null,
): { data: MarkdownTableData; focus: { row: number; col: number } | null } {
  switch (action) {
    case "insert-row-above": {
      if (row === null || row < 0) {
        return { data, focus: null };
      }
      const targetRow = Math.min(row, data.rows.length);
      return {
        data: insertTableRow(data, targetRow - 1),
        focus: { row: targetRow, col: col ?? 0 },
      };
    }

    case "insert-row-below": {
      if (row !== null && row >= 0) {
        const targetRow = Math.min(row, data.rows.length - 1);
        return {
          data: insertTableRow(data, targetRow),
          focus: { row: targetRow + 1, col: col ?? 0 },
        };
      }
      if (row === -1) {
        return {
          data: insertTableRow(data, -1),
          focus: { row: 0, col: col ?? 0 },
        };
      }
      return {
        data: insertTableRow(data, data.rows.length - 1),
        focus: { row: data.rows.length, col: 0 },
      };
    }

    case "delete-row": {
      if (data.rows.length === 0 || row === -1) {
        return { data, focus: null };
      }
      const targetRow = row ?? data.rows.length - 1;
      return {
        data: deleteTableRow(data, targetRow),
        focus: null,
      };
    }

    case "insert-col-left": {
      const targetCol = col ?? 0;
      return {
        data: insertTableColumn(data, targetCol - 1),
        focus: { row: row ?? -1, col: targetCol },
      };
    }

    case "insert-col-right": {
      const targetCol = col ?? data.headers.length - 1;
      return {
        data: insertTableColumn(data, targetCol),
        focus: { row: row ?? -1, col: targetCol + 1 },
      };
    }

    case "delete-col": {
      if (data.headers.length <= 1) {
        return { data, focus: null };
      }
      const targetCol = col ?? data.headers.length - 1;
      return {
        data: deleteTableColumn(data, targetCol),
        focus: null,
      };
    }
  }
}

/** Dispatches a floating table menu action as a single undoable CodeMirror transaction. */
export function runTableMenuAction(
  view: EditorView,
  tableFrom: number,
  action: TableMenuAction,
  row: number | null,
  col: number | null,
): void {
  const field = view.state.field(tablesField, false);
  const table = field?.tables.find((t) => t.from === tableFrom);
  if (!table) return;

  const doc = view.state.doc.toString();

  if (action === "delete-table") {
    let delFrom = table.from;
    let delTo = table.to;
    if (delTo < doc.length && doc[delTo] === "\n") {
      delTo += 1;
    } else if (delFrom > 0 && doc[delFrom - 1] === "\n") {
      delFrom -= 1;
    }

    view.dispatch({
      changes: { from: delFrom, to: delTo, insert: "" },
      selection: { anchor: delFrom },
      userEvent: "input",
      annotations: isolateHistory.of("full"),
    });
    view.focus();
    return;
  }

  const { data: nextData, focus } = applyTableMenuAction(
    table,
    action,
    row,
    col,
  );
  const change = tableEditChange(doc, table, nextData);
  if (!change) return;

  if (focus) {
    pendingFocusByView.set(view, {
      from: table.from,
      row: focus.row,
      col: focus.col,
    });
  }

  view.dispatch({
    changes: change,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
}

function tableContentEqual(a: MarkdownTableData, b: MarkdownTableData): boolean {
  if (a.headers.length !== b.headers.length) return false;
  for (let i = 0; i < a.headers.length; i++) {
    if (a.headers[i] !== b.headers[i]) return false;
  }
  if (a.alignments.length !== b.alignments.length) return false;
  for (let i = 0; i < a.alignments.length; i++) {
    if (a.alignments[i] !== b.alignments[i]) return false;
  }
  if (a.rows.length !== b.rows.length) return false;
  for (let r = 0; r < a.rows.length; r++) {
    const ra = a.rows[r];
    const rb = b.rows[r];
    if (ra.length !== rb.length) return false;
    for (let c = 0; c < ra.length; c++) {
      if (ra[c] !== rb[c]) return false;
    }
  }
  return true;
}

interface PendingFocusRequest {
  from: number;
  row: number;
  col: number;
}

const pendingFocusByView = new WeakMap<EditorView, PendingFocusRequest>();
const controllersByDom = new WeakMap<HTMLElement, TableWidgetController>();

class TableWidgetController {
  readonly root: HTMLDivElement;
  private readonly tableEl: HTMLTableElement;
  private readonly theadEl: HTMLTableSectionElement;
  private readonly tbodyEl: HTMLTableSectionElement;

  private table: MarkdownTable;
  private view: EditorView;
  private activeCell: { row: number; col: number } | null = null;
  private activeInput: HTMLTextAreaElement | null = null;
  private originalValue = "";
  private committing = false;
  private suppressNextClick = false;

  constructor(table: MarkdownTable, view: EditorView) {
    this.table = table;
    this.view = view;

    const wrap = document.createElement("div");
    wrap.className = "cm-table-wrap";
    wrap.contentEditable = "false";

    const scroll = document.createElement("div");
    scroll.className = "cm-table-scroll";

    const tableEl = document.createElement("table");
    tableEl.className = "cm-table";

    const theadEl = document.createElement("thead");
    const tbodyEl = document.createElement("tbody");
    tableEl.appendChild(theadEl);
    tableEl.appendChild(tbodyEl);
    scroll.appendChild(tableEl);
    wrap.appendChild(scroll);

    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "cm-table-menu-btn";
    menuBtn.tabIndex = -1;
    menuBtn.setAttribute("aria-label", "Table actions");
    menuBtn.title = "Table actions";
    menuBtn.textContent = "⋯";
    menuBtn.addEventListener("mousedown", (e) => {
      // Preserve active cell and any pending edits until click reads them
      e.preventDefault();
      e.stopPropagation();
    });
    menuBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const targetRow = this.activeCell ? this.activeCell.row : null;
      const targetCol = this.activeCell ? this.activeCell.col : null;
      this.commitActiveCell(null, false);
      const rect = menuBtn.getBoundingClientRect();
      tableUiHandlers.get(this.view)?.onOpenMenu?.({
        tableFrom: this.table.from,
        row: targetRow,
        col: targetCol,
        rowCount: this.table.rows.length,
        colCount: this.table.headers.length,
        anchor: { x: rect.right, y: rect.bottom + 4 },
      });
    });
    wrap.appendChild(menuBtn);

    this.root = wrap;
    this.tableEl = tableEl;
    this.theadEl = theadEl;
    this.tbodyEl = tbodyEl;

    this.renderTable();
    this.consumePendingFocus();
  }

  private setEditingState(editing: boolean): void {
    this.root.classList.toggle("is-editing", editing);
  }

  update(nextTable: MarkdownTable, view: EditorView): void {
    const contentChanged = !tableContentEqual(this.table, nextTable);
    this.table = nextTable;
    this.view = view;

    if (contentChanged) {
      this.activeCell = null;
      this.activeInput = null;
      this.setEditingState(false);
      this.renderTable();
    }

    this.consumePendingFocus();
  }

  private renderTable(): void {
    this.theadEl.textContent = "";
    this.tbodyEl.textContent = "";

    const headerRow = document.createElement("tr");
    for (let c = 0; c < this.table.headers.length; c++) {
      const th = document.createElement("th");
      this.setupCellElement(th, -1, c, this.table.headers[c]);
      headerRow.appendChild(th);
    }
    this.theadEl.appendChild(headerRow);

    for (let r = 0; r < this.table.rows.length; r++) {
      const tr = document.createElement("tr");
      const rowData = this.table.rows[r];
      for (let c = 0; c < this.table.headers.length; c++) {
        const td = document.createElement("td");
        this.setupCellElement(td, r, c, rowData[c] ?? "");
        tr.appendChild(td);
      }
      this.tbodyEl.appendChild(tr);
    }
  }

  private setupCellElement(
    cellEl: HTMLTableCellElement,
    row: number,
    col: number,
    cellText: string,
  ): void {
    cellEl.dataset.row = String(row);
    cellEl.dataset.col = String(col);

    const alignment = this.table.alignments[col] ?? null;
    if (alignment) {
      cellEl.style.textAlign = alignment;
    }

    this.renderCellReadView(cellEl, cellText);

    const findClickedLink = (
      target: HTMLElement | null,
    ):
      | { kind: "link"; href: string }
      | { kind: "page"; target: string }
      | null => {
      const linkEl = target?.closest("a[data-table-link]") as HTMLElement | null;
      if (linkEl && cellEl.contains(linkEl)) {
        const href =
          linkEl.getAttribute("data-table-link") ?? linkEl.getAttribute("href");
        if (href) return { kind: "link", href };
      }
      const pageLinkEl = target?.closest(
        ".table-page-link[data-page-target]",
      ) as HTMLElement | null;
      if (pageLinkEl && cellEl.contains(pageLinkEl)) {
        const pageTarget = pageLinkEl.getAttribute("data-page-target");
        if (pageTarget) return { kind: "page", target: pageTarget };
      }
      return null;
    };

    cellEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      this.suppressNextClick = false;
      if (
        !this.activeCell ||
        (this.activeCell.row === row && this.activeCell.col === col)
      ) {
        return;
      }

      // Prevent blur from detaching the table DOM before the target cell/link is handled
      e.preventDefault();
      e.stopPropagation();

      const clickedLink = findClickedLink(e.target as HTMLElement | null);
      if (clickedLink) {
        this.suppressNextClick = true;
        window.addEventListener(
          "mouseup",
          () => {
            window.setTimeout(() => {
              this.suppressNextClick = false;
            }, 0);
          },
          { once: true, capture: true },
        );
        this.commitActiveCell(null, false);
        if (clickedLink.kind === "link") {
          tableUiHandlers.get(this.view)?.onOpenLink(clickedLink.href);
        } else {
          tableUiHandlers.get(this.view)?.onOpenPageLink(clickedLink.target);
        }
        return;
      }

      this.enterEditMode(row, col);
    });

    cellEl.addEventListener("click", (e) => {
      if (this.suppressNextClick) {
        this.suppressNextClick = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (
        this.activeCell &&
        this.activeCell.row === row &&
        this.activeCell.col === col
      ) {
        return;
      }

      const clickedLink = findClickedLink(e.target as HTMLElement | null);
      if (clickedLink) {
        e.preventDefault();
        e.stopPropagation();
        if (clickedLink.kind === "link") {
          tableUiHandlers.get(this.view)?.onOpenLink(clickedLink.href);
        } else {
          tableUiHandlers.get(this.view)?.onOpenPageLink(clickedLink.target);
        }
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      this.enterEditMode(row, col);
    });

    cellEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const x = e.clientX;
      const y = e.clientY;
      this.commitActiveCell(null, false);
      tableUiHandlers.get(this.view)?.onOpenMenu?.({
        tableFrom: this.table.from,
        row,
        col,
        rowCount: this.table.rows.length,
        colCount: this.table.headers.length,
        anchor: { x, y },
      });
    });
  }

  private renderCellReadView(
    cellEl: HTMLTableCellElement,
    cellText: string,
  ): void {
    cellEl.classList.remove("cm-table-cell-editing");
    cellEl.textContent = "";
    const viewDiv = document.createElement("div");
    viewDiv.className = "cm-table-cell-view";
    if (cellText.length > 0) {
      viewDiv.innerHTML = renderTableCellHtml(cellText);
    }
    cellEl.appendChild(viewDiv);
  }

  private getCellElement(
    row: number,
    col: number,
  ): HTMLTableCellElement | null {
    return this.tableEl.querySelector(
      `[data-row="${row}"][data-col="${col}"]`,
    ) as HTMLTableCellElement | null;
  }

  private getCellValue(row: number, col: number): string {
    if (row === -1) {
      return this.table.headers[col] ?? "";
    }
    return this.table.rows[row]?.[col] ?? "";
  }

  private consumePendingFocus(): void {
    const req = pendingFocusByView.get(this.view);
    if (!req || req.from !== this.table.from) return;
    pendingFocusByView.delete(this.view);
    const { row, col } = req;
    if (this.root.isConnected) {
      this.enterEditMode(row, col);
    } else {
      requestAnimationFrame(() => {
        if (this.root.isConnected) {
          this.enterEditMode(row, col);
        }
      });
    }
  }

  private enterEditMode(row: number, col: number): void {
    if (
      col < 0 ||
      col >= this.table.headers.length ||
      row < -1 ||
      row >= this.table.rows.length
    ) {
      return;
    }

    if (
      this.activeCell &&
      (this.activeCell.row !== row || this.activeCell.col !== col)
    ) {
      const dispatched = this.commitActiveCell({ row, col });
      if (dispatched) return;
    }

    const cellEl = this.getCellElement(row, col);
    if (!cellEl) return;

    const value = this.getCellValue(row, col);
    this.activeCell = { row, col };
    this.originalValue = value;
    this.setEditingState(true);

    cellEl.classList.add("cm-table-cell-editing");
    cellEl.textContent = "";

    const textarea = document.createElement("textarea");
    textarea.rows = 1;
    textarea.className = "cm-table-cell-input";
    textarea.value = value;
    textarea.setAttribute(
      "aria-label",
      row === -1
        ? `Header column ${col + 1}`
        : `Row ${row + 1}, column ${col + 1}`,
    );

    const alignment = this.table.alignments[col] ?? null;
    if (alignment) {
      textarea.style.textAlign = alignment;
    }

    const autoSize = () => {
      textarea.style.height = "auto";
      if (textarea.scrollHeight > 0) {
        textarea.style.height = `${textarea.scrollHeight}px`;
      }
    };

    textarea.addEventListener("input", autoSize);

    textarea.addEventListener("keydown", (e) => {
      if (e.isComposing) return;

      if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.shiftKey ? "prev" : "next";
        const target = nextTableCell(
          this.table.rows.length,
          this.table.headers.length,
          row,
          col,
          dir,
        );
        this.commitActiveCell(target, target?.appendRow === true);
        return;
      }

      if (e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        const target = nextTableCell(
          this.table.rows.length,
          this.table.headers.length,
          row,
          col,
          "down",
        );
        this.commitActiveCell(target, false);
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.cancelActiveCell();
      }
    });

    textarea.addEventListener("blur", () => {
      if (this.committing) return;
      this.commitActiveCell(null, false);
    });

    cellEl.appendChild(textarea);
    this.activeInput = textarea;

    textarea.focus();
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    autoSize();
    requestAnimationFrame(autoSize);
  }

  private cancelActiveCell(): void {
    if (!this.activeCell) return;
    const { row, col } = this.activeCell;
    const original = this.originalValue;
    this.committing = true;
    this.activeCell = null;
    this.activeInput = null;
    this.setEditingState(false);
    const cellEl = this.getCellElement(row, col);
    if (cellEl) {
      this.renderCellReadView(cellEl, original);
    }
    this.committing = false;
  }

  private buildPendingData(): MarkdownTableData {
    if (!this.activeCell || !this.activeInput) {
      return this.table;
    }
    const newValue = this.activeInput.value;
    if (newValue === this.originalValue) {
      return this.table;
    }
    return updateTableCell(
      this.table,
      this.activeCell.row,
      this.activeCell.col,
      newValue,
    );
  }

  /** Commits the active cell (if changed) and optionally appends a row.
   *  Returns true if a CodeMirror transaction was dispatched. */
  private commitActiveCell(
    nextFocus: TableCellTarget | null,
    appendRow = false,
  ): boolean {
    if (!this.activeCell || !this.activeInput) {
      if (nextFocus) {
        this.enterEditMode(nextFocus.row, nextFocus.col);
      }
      return false;
    }

    const { row, col } = this.activeCell;
    let nextData = this.buildPendingData();
    if (appendRow) {
      nextData = insertTableRow(nextData, nextData.rows.length - 1);
    }

    this.committing = true;
    this.activeCell = null;
    this.activeInput = null;
    this.setEditingState(false);

    const doc = this.view.state.doc.toString();
    const change =
      nextData !== this.table ? tableEditChange(doc, this.table, nextData) : null;

    if (change) {
      if (nextFocus) {
        pendingFocusByView.set(this.view, {
          from: this.table.from,
          row: nextFocus.row,
          col: nextFocus.col,
        });
      }
      this.view.dispatch({
        changes: change,
        userEvent: "input",
        annotations: isolateHistory.of("full"),
      });
      this.committing = false;
      return true;
    }

    const cellEl = this.getCellElement(row, col);
    if (cellEl) {
      this.renderCellReadView(cellEl, this.getCellValue(row, col));
    }
    this.committing = false;

    if (nextFocus) {
      this.enterEditMode(nextFocus.row, nextFocus.col);
    }
    return false;
  }
}

class MarkdownTableWidget extends WidgetType {
  readonly table: MarkdownTable;

  constructor(table: MarkdownTable) {
    super();
    this.table = table;
  }

  eq(other: MarkdownTableWidget): boolean {
    return (
      this.table.from === other.table.from &&
      this.table.to === other.table.to &&
      tableContentEqual(this.table, other.table)
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const controller = new TableWidgetController(this.table, view);
    controllersByDom.set(controller.root, controller);
    return controller.root;
  }

  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const controller = controllersByDom.get(dom);
    if (!controller) return false;
    controller.update(this.table, view);
    return true;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export interface TablesFieldState {
  tables: MarkdownTable[];
  decorations: DecorationSet;
}

function buildTablesState(state: EditorState): TablesFieldState {
  const tables = tableReplacementSpecs(state);
  if (tables.length === 0) {
    return { tables, decorations: Decoration.none };
  }

  const ranges: Range<Decoration>[] = [];
  for (const table of tables) {
    ranges.push(
      Decoration.replace({
        widget: new MarkdownTableWidget(table),
        block: true,
      }).range(table.from, table.to),
    );
  }

  return {
    tables,
    decorations: Decoration.set(ranges, true),
  };
}

/** StateField tracking visible GFM tables and their block replace decorations. */
export const tablesField = StateField.define<TablesFieldState>({
  create(state) {
    return buildTablesState(state);
  },

  update(value, tr) {
    const togglesChanged =
      tr.state.field(toggleField, false) !==
      tr.startState.field(toggleField, false);
    if (!tr.docChanged && !togglesChanged) {
      return value;
    }
    return buildTablesState(tr.state);
  },

  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(f).decorations),
  ],
});

/** CodeMirror 6 extension rendering GFM Markdown tables as jump-free editable widgets. */
export function tablesExtension(): Extension {
  return [tablesField];
}
