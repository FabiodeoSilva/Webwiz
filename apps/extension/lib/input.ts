// Keyboard rules (extension doc, Section 5.11): bound keys are ours while playing,
// except while focus is in a text field, select or editable region, such as the
// wiki's search box.
// Skeleton slice 1 has no pause menu, so Escape dismisses (CLAUDE.md, F0); it
// becomes "pause" when the pause menu lands (Section 2.3).

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export const isTyping = (active: Element | null): boolean => {
  if (!active) return false;
  if (EDITABLE_TAGS.has(active.tagName.toUpperCase())) return true;
  const editable = active.closest("[contenteditable]");
  return !!editable && editable.getAttribute("contenteditable")?.toLowerCase() !== "false";
};

export const isDismissKey = (event: { key: string; isComposing?: boolean }, active: Element | null): boolean =>
  event.key === "Escape" && !event.isComposing && !isTyping(active);
