// Pure arbitration for one post-layout opportunity. Interaction may write, so
// only one action runs per opportunity; alternate with background when both
// are due, and alternate action families when both have queued work.
export type LayoutAction = "props" | "link";
export type LayoutLane = LayoutAction | "background";
export function chooseLayoutLane(o: {
  props: boolean;
  link: boolean;
  background: boolean;
  previousAction: LayoutAction | null;
  lastAction: LayoutAction;
}): LayoutLane {
  if (!o.props && !o.link) return "background";
  if (o.background && o.previousAction !== null) return "background";
  if (o.props && o.link) return o.lastAction === "props" ? "link" : "props";
  return o.props ? "props" : "link";
}
