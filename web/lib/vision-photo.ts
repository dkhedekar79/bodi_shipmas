export const MAX_VISION_QUESTION = 500;
export const MAX_VISION_PHOTO_CHARS = 1_400_000;

export interface VisionDiagram {
  title: string;
  nodes: { slot: number; label: string }[];
  arrows: [number, number][];
}

export interface VisionAnswer {
  reply: string;
  diagram?: VisionDiagram;
}
