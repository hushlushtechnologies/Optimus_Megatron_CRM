"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import type { ColumnOrderState, SortingState, VisibilityState } from "@tanstack/react-table";

/* =========================================================
   TYPES
========================================================= */

interface TablePreferences {
  columnVisibility: VisibilityState;
  columnOrder: ColumnOrderState;
  sorting: SortingState;
}

/* =========================================================
   HYDRATION DETECTION
========================================================= */

function subscribeToHydration() {
  return () => {};
}

function getClientSnapshot(): boolean {
  return true;
}

function getServerSnapshot(): boolean {
  return false;
}

/* =========================================================
   LOAD SAVED PREFERENCES
========================================================= */

function loadPreferences(storageKey: string, defaults: TablePreferences): TablePreferences {
  if (typeof window === "undefined") {
    return defaults;
  }

  try {
    const saved = window.localStorage.getItem(storageKey);

    if (!saved) {
      return defaults;
    }

    const parsed = JSON.parse(saved) as Partial<TablePreferences>;

    return {
      columnVisibility: {
        ...defaults.columnVisibility,
        ...parsed.columnVisibility,
      },

      columnOrder: Array.isArray(parsed.columnOrder) ? parsed.columnOrder : defaults.columnOrder,

      sorting: Array.isArray(parsed.sorting) ? parsed.sorting : defaults.sorting,
    };
  } catch {
    return defaults;
  }
}

/* =========================================================
   TABLE PREFERENCES HOOK
========================================================= */

export function useTablePreferences(storageKey: string, defaults: TablePreferences) {
  /* =======================================================
     HYDRATION STATE
  ======================================================= */

  const isHydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot);

  /* =======================================================
     PREFERENCES STATE
  ======================================================= */

  const [preferences, setPreferences] = useState<TablePreferences>(() =>
    loadPreferences(storageKey, defaults),
  );

  /*
   * Server rendering and initial browser hydration must
   * use identical default preferences.
   *
   * Apply saved localStorage preferences only after
   * hydration has completed.
   */

  const activePreferences = isHydrated ? preferences : defaults;

  /* =======================================================
     SAVE PREFERENCES
  ======================================================= */

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      // Storage may be unavailable or full.
    }
  }, [preferences, storageKey, isHydrated]);

  /* =======================================================
     COLUMN VISIBILITY
  ======================================================= */

  function setColumnVisibility(visibility: VisibilityState) {
    setPreferences((previous) => ({
      ...previous,
      columnVisibility: visibility,
    }));
  }

  /* =======================================================
     COLUMN ORDER
  ======================================================= */

  function setColumnOrder(order: ColumnOrderState) {
    setPreferences((previous) => ({
      ...previous,
      columnOrder: order,
    }));
  }

  /* =======================================================
     SORTING
  ======================================================= */

  function setSorting(sorting: SortingState) {
    setPreferences((previous) => ({
      ...previous,
      sorting,
    }));
  }

  /* =======================================================
     RESET PREFERENCES
  ======================================================= */

  function reset() {
    setPreferences({
      columnVisibility: {
        ...defaults.columnVisibility,
      },

      columnOrder: [...defaults.columnOrder],

      sorting: [...defaults.sorting],
    });
  }

  /* =======================================================
     RETURN
  ======================================================= */

  return {
    columnVisibility: activePreferences.columnVisibility,
    setColumnVisibility,

    columnOrder: activePreferences.columnOrder,
    setColumnOrder,

    sorting: activePreferences.sorting,
    setSorting,

    reset,
    isHydrated,
  };
}
