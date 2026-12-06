import { create } from "zustand";

let toastTimer = null;

export const useUiStore = create((set) => ({
  libraryOpen: false,
  saveOpen: false,
  compareOpen: false,
  paletteOpen: false,
  inspectorOpen: false,
  dockCollapsed: false,
  toast: null,

  openLibrary: () => set({ libraryOpen: true }),
  closeLibrary: () => set({ libraryOpen: false }),
  openSave: () => set({ saveOpen: true }),
  closeSave: () => set({ saveOpen: false }),
  openCompare: () => set({ compareOpen: true }),
  closeCompare: () => set({ compareOpen: false }),
  openPalette: () => set({ paletteOpen: true }),
  closePalette: () => set({ paletteOpen: false }),
  openInspector: () => set({ inspectorOpen: true }),
  closeInspector: () => set({ inspectorOpen: false }),
  toggleDock: () => set((state) => ({ dockCollapsed: !state.dockCollapsed })),
  setDockCollapsed: (dockCollapsed) => set({ dockCollapsed }),
  expandDock: () => set({ dockCollapsed: false }),
  closeDrawers: () => set({ paletteOpen: false, inspectorOpen: false }),

  showToast(message, tone = "info") {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast: { message, tone, id: Date.now() } });
    toastTimer = setTimeout(() => set({ toast: null }), 3800);
  },

  clearToast() {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast: null });
  },
}));
