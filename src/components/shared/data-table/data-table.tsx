"use client";

import { useId, useMemo, useRef, type CSSProperties, type ReactNode } from "react";

import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type ColumnOrderState,
  type ColumnPinningState,
  type Header,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";

import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";

import { CSS } from "@dnd-kit/utilities";

import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical } from "lucide-react";

import { Skeleton } from "@/src/components/ui/skeleton";
import { cn } from "@/src/lib/utils/cn";

import { TableScrollControls } from "@/src/components/shared/data-table/table-scroll-controls";

/* =========================================================
   TYPES
========================================================= */

interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];

  isLoading?: boolean;
  emptyState?: ReactNode;

  getRowId?: (row: TData) => string;

  enableRowSelection?: boolean;

  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (selection: RowSelectionState) => void;

  sorting?: SortingState;
  onSortingChange?: (sorting: SortingState) => void;

  columnVisibility?: VisibilityState;
  onColumnVisibilityChange?: (visibility: VisibilityState) => void;

  columnOrder?: ColumnOrderState;
  onColumnOrderChange?: (order: ColumnOrderState) => void;

  /** Optional fixed columns, in their desired left/right order. */
  columnPinning?: ColumnPinningState;

  enableColumnResizing?: boolean;

  ariaLabel?: string;
}

/* =========================================================
   PINNED COLUMN STYLES
========================================================= */

function getPinnedColumnStyles<TData>(column: Column<TData, unknown>): CSSProperties {
  const pinned = column.getIsPinned();

  if (!pinned) {
    return { width: column.getSize() };
  }

  const isLeftBoundary = pinned === "left" && column.getIsLastColumn("left");
  const isRightBoundary = pinned === "right" && column.getIsFirstColumn("right");

  return {
    width: column.getSize(),
    position: "sticky",
    left: pinned === "left" ? column.getStart("left") : undefined,
    right: pinned === "right" ? column.getAfter("right") : undefined,
    boxShadow: isLeftBoundary
      ? "1px 0 0 var(--color-border), 5px 0 8px -6px rgba(0, 0, 0, 0.25)"
      : isRightBoundary
        ? "-1px 0 0 var(--color-border), -5px 0 8px -6px rgba(0, 0, 0, 0.25)"
        : undefined,
  };
}

/* =========================================================
   DATA TABLE
========================================================= */

export function DataTable<TData>(props: DataTableProps<TData>) {
  return <DataTableContent {...props} />;
}

/* =========================================================
   TABLE CONTENT
========================================================= */

function DataTableContent<TData>({
  columns,
  data,
  isLoading = false,
  emptyState,
  getRowId,
  enableRowSelection = false,
  rowSelection,
  onRowSelectionChange,
  sorting,
  onSortingChange,
  columnVisibility,
  onColumnVisibilityChange,
  columnOrder,
  onColumnOrderChange,
  columnPinning,
  enableColumnResizing = false,
  ariaLabel,
}: DataTableProps<TData>) {
  /* =======================================================
     REFS / IDS
  ======================================================= */

  const scrollRef = useRef<HTMLDivElement>(null);

  const generatedId = useId();

  const dndId = `data-table-dnd-${generatedId}`;

  const hasPinnedColumns = Boolean(columnPinning?.left?.length || columnPinning?.right?.length);

  /* =======================================================
     DND SENSORS
  ======================================================= */

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),

    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  /* =======================================================
     TANSTACK TABLE
  ======================================================= */

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,

    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),

    getRowId,

    enableRowSelection,

    enableColumnPinning: hasPinnedColumns,
    columnResizeMode: "onChange",
    enableColumnResizing,

    state: {
      ...(rowSelection !== undefined ? { rowSelection } : {}),

      ...(sorting !== undefined ? { sorting } : {}),

      ...(columnVisibility !== undefined ? { columnVisibility } : {}),

      ...(columnOrder !== undefined ? { columnOrder } : {}),

      ...(columnPinning !== undefined ? { columnPinning } : {}),
    },

    /* =====================================================
       ROW SELECTION
    ===================================================== */

    onRowSelectionChange: onRowSelectionChange
      ? (updater) => {
          const next = typeof updater === "function" ? updater(rowSelection ?? {}) : updater;

          onRowSelectionChange(next);
        }
      : undefined,

    /* =====================================================
       SORTING
    ===================================================== */

    onSortingChange: onSortingChange
      ? (updater) => {
          const next = typeof updater === "function" ? updater(sorting ?? []) : updater;

          onSortingChange(next);
        }
      : undefined,

    /* =====================================================
       COLUMN VISIBILITY
    ===================================================== */

    onColumnVisibilityChange: onColumnVisibilityChange
      ? (updater) => {
          const next = typeof updater === "function" ? updater(columnVisibility ?? {}) : updater;

          onColumnVisibilityChange(next);
        }
      : undefined,

    /* =====================================================
       COLUMN ORDER
    ===================================================== */

    onColumnOrderChange: onColumnOrderChange
      ? (updater) => {
          const next = typeof updater === "function" ? updater(columnOrder ?? []) : updater;

          onColumnOrderChange(next);
        }
      : undefined,
  });

  /* =======================================================
     VISIBLE COLUMNS
  ======================================================= */

  // Use the same left/center/right order for headers, rows and skeletons.
  const visibleColumns = hasPinnedColumns
    ? [
        ...table.getLeftVisibleLeafColumns(),
        ...table.getCenterVisibleLeafColumns(),
        ...table.getRightVisibleLeafColumns(),
      ]
    : table.getVisibleLeafColumns();

  const draggableIds = visibleColumns
    .filter((column) => !column.getIsPinned() && column.id !== "select" && column.id !== "actions")
    .map((column) => column.id);

  /* =======================================================
     TABLE WIDTH
  ======================================================= */

  const tableWidth = hasPinnedColumns
    ? visibleColumns.reduce((total, column) => total + column.getSize(), 0)
    : table.getTotalSize();

  /* =======================================================
     SCROLL CONTROLS KEY
  ======================================================= */

  const scrollContentKey = useMemo(
    () =>
      [
        columnOrder?.join(",") ?? "",
        JSON.stringify(columnVisibility ?? {}),
        JSON.stringify(columnPinning ?? {}),
        tableWidth,
      ].join(":"),
    [columnOrder, columnVisibility, columnPinning, tableWidth],
  );

  /* =======================================================
     COLUMN DRAG END
  ======================================================= */

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (!over || active.id === over.id || !onColumnOrderChange) {
      return;
    }

    const activeId = String(active.id);
    const overId = String(over.id);

    // Fixed columns must not be drag sources or drop targets.
    if (!draggableIds.includes(activeId) || !draggableIds.includes(overId)) {
      return;
    }

    // TanStack resolves the persisted order and appends any new columns.
    const currentOrder = table.getAllLeafColumns().map((column) => column.id);
    const oldIndex = currentOrder.indexOf(activeId);
    const newIndex = currentOrder.indexOf(overId);

    if (oldIndex === -1 || newIndex === -1) {
      return;
    }

    const next = arrayMove(currentOrder, oldIndex, newIndex);

    if (!hasPinnedColumns) {
      onColumnOrderChange(next);
      return;
    }

    const left = (columnPinning?.left ?? []).filter((id) => next.includes(id));
    const right = (columnPinning?.right ?? []).filter((id) => next.includes(id));
    const center = next.filter((id) => !left.includes(id) && !right.includes(id));

    onColumnOrderChange([...left, ...center, ...right]);
  }

  /* =======================================================
     EMPTY STATE
  ======================================================= */

  if (!isLoading && data.length === 0) {
    return <>{emptyState}</>;
  }

  /* =======================================================
     HEADER GROUP
  ======================================================= */

  const headerGroups = table.getHeaderGroups();

  /* =======================================================
     UI
  ======================================================= */

  return (
    <div className="surface-card min-w-0 overflow-hidden">
      {/* ===================================================
          HORIZONTAL SCROLL AREA
      =================================================== */}

      <div
        ref={scrollRef}
        role="region"
        aria-label={ariaLabel ?? "Data table"}
        tabIndex={0}
        className={cn(
          "scrollbar-hidden",
          "min-w-0 overflow-x-auto overscroll-x-contain",
          "focus-visible:outline-none",
          "focus-visible:ring-2",
          "focus-visible:ring-inset",
          "focus-visible:ring-primary",
        )}
      >
        <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <table
            className={cn(
              "text-left",
              hasPinnedColumns ? "table-fixed border-separate border-spacing-0" : "border-collapse",
            )}
            style={{
              width: tableWidth,
            }}
          >
            {/* Fixed table layout keeps actual widths and sticky offsets in sync. */}
            {hasPinnedColumns && (
              <colgroup>
                {visibleColumns.map((column) => (
                  <col key={column.id} style={{ width: column.getSize() }} />
                ))}
              </colgroup>
            )}

            {/* =============================================
                TABLE HEADER
            ============================================= */}

            <thead className={cn("bg-card sticky top-0", hasPinnedColumns ? "z-30" : "z-10")}>
              <SortableContext items={draggableIds} strategy={horizontalListSortingStrategy}>
                {headerGroups.map((headerGroup) => (
                  <tr key={headerGroup.id} className="border-border border-b">
                    {headerGroup.headers.map((header) => (
                      <DraggableHeader
                        key={header.id}
                        header={header}
                        draggable={!!onColumnOrderChange && draggableIds.includes(header.column.id)}
                        enableColumnResizing={enableColumnResizing}
                        hasPinnedColumns={hasPinnedColumns}
                      />
                    ))}
                  </tr>
                ))}
              </SortableContext>
            </thead>

            {/* =============================================
                TABLE BODY
            ============================================= */}

            <tbody>
              {isLoading
                ? Array.from({
                    length: 6,
                  }).map((_, rowIndex) => (
                    <tr
                      key={`skeleton-${rowIndex}`}
                      className="group/data-row border-border border-b last:border-0"
                    >
                      {visibleColumns.map((column) => (
                        <td
                          key={column.id}
                          style={getPinnedColumnStyles(column)}
                          className={cn(
                            "px-4 py-3",
                            hasPinnedColumns && "border-border border-b group-last/data-row:border-b-0",
                            column.getIsPinned() && "bg-card z-10 px-2",
                          )}
                        >
                          <Skeleton className="h-4 w-full max-w-32" />
                        </td>
                      ))}
                    </tr>
                  ))
                : table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      data-state={row.getIsSelected() ? "selected" : undefined}
                      className={cn(
                        "group/data-row border-border hover:bg-card-hover border-b transition-colors last:border-0",
                        row.getIsSelected() && "bg-primary/5",
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          style={{
                            ...getPinnedColumnStyles(cell.column),
                            backgroundColor:
                              cell.column.getIsPinned() && row.getIsSelected()
                                ? "color-mix(in srgb, var(--color-card) 95%, var(--color-primary) 5%)"
                                : undefined,
                          }}
                          className={cn(
                            "text-text-primary px-4 py-3 text-sm",
                            hasPinnedColumns &&
                              "border-border border-b break-words group-last/data-row:border-b-0",
                            cell.column.getIsPinned() &&
                              "bg-card group-hover/data-row:bg-card-hover z-10 px-2 focus-within:z-20",
                          )}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
            </tbody>
          </table>
        </DndContext>
      </div>

      {/* ===================================================
          HORIZONTAL SCROLL NAVIGATION
      =================================================== */}

      <TableScrollControls scrollRef={scrollRef} contentKey={scrollContentKey} />
    </div>
  );
}

/* =========================================================
   DRAGGABLE HEADER
========================================================= */

function DraggableHeader<TData>({
  header,
  draggable,
  enableColumnResizing,
  hasPinnedColumns,
}: {
  header: Header<TData, unknown>;
  draggable: boolean;
  enableColumnResizing: boolean;
  hasPinnedColumns: boolean;
}) {
  const pinned = header.column.getIsPinned();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: header.column.id,
    disabled: { draggable: !draggable, droppable: !draggable },
  });

  const style: CSSProperties = {
    ...getPinnedColumnStyles(header.column),
    width: header.getSize(),
    transform: pinned ? undefined : CSS.Translate.toString(transform),
    transition: pinned ? undefined : transition,
    opacity: isDragging ? 0.6 : 1,
    position: pinned ? "sticky" : "relative",
    zIndex: pinned ? 30 : isDragging ? 20 : undefined,
  };

  const canSort = header.column.getCanSort();

  const sortDir = header.column.getIsSorted();

  /* =======================================================
     ACCESSIBLE HEADER LABEL
  ======================================================= */

  const headerValue = header.column.columnDef.header;

  const headerLabel =
    typeof headerValue === "string"
      ? headerValue
      : ["select", "actions", "image"].includes(header.column.id)
        ? ""
        : header.column.id.replace(/_/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());

  return (
    <th
      ref={setNodeRef}
      style={style}
      scope="col"
      colSpan={header.colSpan}
      aria-sort={
        sortDir === "asc" ? "ascending" : sortDir === "desc" ? "descending" : canSort ? "none" : undefined
      }
      className={cn(
        "text-label px-4 py-3 whitespace-nowrap",
        hasPinnedColumns && "border-border border-b",
        pinned && "bg-card px-2",
      )}
    >
      <div
        className={cn("flex items-center gap-1.5", hasPinnedColumns && !pinned && "min-w-0 overflow-hidden")}
      >
        {/* ===============================================
            DRAG HANDLE
        =============================================== */}

        {draggable && (
          <button
            type="button"
            aria-label={
              headerLabel
                ? `Reorder ${headerLabel} column. Press Space to pick up, use Arrow keys to move, then Space to drop.`
                : "Reorder column. Press Space to pick up, use Arrow keys to move, then Space to drop."
            }
            title="Drag to reorder, or use keyboard"
            {...attributes}
            {...listeners}
            className="text-text-subtle hover:text-text-muted shrink-0 cursor-grab touch-none transition-colors active:cursor-grabbing"
          >
            <GripVertical className="size-3.5" aria-hidden="true" />
          </button>
        )}

        {/* ===============================================
            SORTABLE HEADER
        =============================================== */}

        {header.isPlaceholder ? null : canSort ? (
          <button
            type="button"
            onClick={header.column.getToggleSortingHandler()}
            className="text-label hover:text-text-primary flex items-center gap-1 transition-colors"
          >
            {flexRender(header.column.columnDef.header, header.getContext())}

            {sortDir === "asc" ? (
              <ArrowUp className="size-3" aria-hidden="true" />
            ) : sortDir === "desc" ? (
              <ArrowDown className="size-3" aria-hidden="true" />
            ) : (
              <ArrowUpDown className="size-3 opacity-40" aria-hidden="true" />
            )}
          </button>
        ) : (
          flexRender(header.column.columnDef.header, header.getContext())
        )}
      </div>

      {/* ===============================================
          COLUMN RESIZE HANDLE
      =============================================== */}

      {enableColumnResizing && !pinned && header.column.getCanResize() && (
        <div
          onMouseDown={header.getResizeHandler()}
          onTouchStart={header.getResizeHandler()}
          className={cn(
            `hover:bg-primary/40 absolute top-0 right-0 h-full w-1 cursor-col-resize touch-none select-none`,
            header.column.getIsResizing() && "bg-primary",
          )}
        />
      )}
    </th>
  );
}

/* =========================================================
   SELECTION COLUMN
========================================================= */

export function createSelectionColumn<TData>(
  getRowLabel?: (row: TData) => string,
): ColumnDef<TData, unknown> {
  return {
    id: "select",
    size: 40,
    enableResizing: false,

    header: ({ table }) => (
      <label className="relative inline-flex size-4 cursor-pointer items-center justify-center before:absolute before:-inset-2.5 before:content-['']">
        <input
          type="checkbox"
          aria-label="Select all rows"
          checked={table.getIsAllRowsSelected()}
          ref={(el) => {
            if (el) {
              el.indeterminate = table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected();
            }
          }}
          onChange={table.getToggleAllRowsSelectedHandler()}
          className="border-border accent-primary size-4 rounded"
        />
      </label>
    ),

    cell: ({ row }) => (
      <label className="relative inline-flex size-4 cursor-pointer items-center justify-center before:absolute before:-inset-2.5 before:content-['']">
        <input
          type="checkbox"
          aria-label={getRowLabel ? `Select ${getRowLabel(row.original)}` : "Select row"}
          checked={row.getIsSelected()}
          onChange={row.getToggleSelectedHandler()}
          className="border-border accent-primary size-4 rounded"
        />
      </label>
    ),
  };
}
