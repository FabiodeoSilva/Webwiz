// Seeing the planes (ADR-031, decision 5): the depth cues, as tuning. Data only.

/** How each physical plane reads on screen; Play and Screen draw as they are. */
export const PLANE_LOOK = {
  /** Fore, between Jay and the camera: larger, with a soft wide shadow. */
  foreScale: 1.08,
  foreShadowPx: 16,
  foreShadowAlpha: 0.25,
  /** Far, behind his body: slightly darker. */
  farDim: 0.85,
  /** Back, behind the page (seen only through its holes): smaller and dimmed. */
  backScale: 0.94,
  backDim: 0.7,
} as const;
