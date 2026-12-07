
export interface FlowerPalette {
  primary: string;   // Petal primary (emissive, translucency tint)
  secondary: string; // Petal surface color
  stem: string;      // Stem color
  leaf: string;      // Leaf tint overlay
}

export interface FlowerBehavior {
  growthSpringConfig: { mass: number; tension: number; friction: number };
  bloomSpringConfig:  { mass: number; tension: number; friction: number };
}

export interface FlowerPlacement {
  /** World-space anchor [x, y, z]. x < 0 = left third */
  anchor: [number, number, number];
  scale: number;
}

export interface FlowerSpecies {
  id: string;
  name: string;
  petalCount: number;
  layers: number;
  baseScale: number;
}

export interface FlowerConfig {
  species:   FlowerSpecies;
  palette:   FlowerPalette;
  behavior:  FlowerBehavior;
  placement: FlowerPlacement;
}

// ─── Preset: Vespera Lily — warm pink ────────────────────────────────────────

export const LILY_PALETTE: FlowerPalette = {
  primary:   '#f87979',   // warm rose — petal emissive tint
  secondary: '#fce8e8',   // soft blush white — petal surface
  stem:      '#3d6b38',   // deep botanical green
  leaf:      '#4a7a42',   // rich leaf green
};

export const DEFAULT_FLOWER_CONFIG: FlowerConfig = {
  species: {
    id:         'vespera_lily',
    name:       'Vespera Lily',
    petalCount: 6,
    layers:     2,
    baseScale:  1.0,
  },
  palette:  LILY_PALETTE,
  behavior: {
    growthSpringConfig: { mass: 1, tension: 120, friction: 14 },
    bloomSpringConfig:  { mass: 1, tension: 80,  friction: 13 },
  },
  placement: {
    // Lower-left third anchor; flower arcs toward upper-center naturally
    anchor: [-3.2, -3.8, -1.0],
    scale:  1.0,
  },
};

// ─── Future palette presets (architecture ready) ──────────────────────────────

export const LILY_WHITE_PALETTE: FlowerPalette = {
  primary:   '#e8e0d0',
  secondary: '#f8f6f2',
  stem:      '#3d6b38',
  leaf:      '#4a7a42',
};

export const LILY_LAVENDER_PALETTE: FlowerPalette = {
  primary:   '#c8a4e8',
  secondary: '#ede0f8',
  stem:      '#3d6b38',
  leaf:      '#4a7a42',
};

export const LILY_ORANGE_PALETTE: FlowerPalette = {
  primary:   '#f87040',
  secondary: '#fde0c8',
  stem:      '#3d6b38',
  leaf:      '#4a7a42',
};

// ─── Botanical Point-Lines Species & Calibration ──────────────────────────────

export type FlowerId =
  | 'waterlily'
  | 'lily'
  | 'rose'
  | 'spider'
  | 'sunflower'
  | 'lavender'
  | 'hydrangea'
  | 'tulip'
  | 'bouquet';

export interface FlowerPreset {
  id: FlowerId;
  label: string;
  badge: string;
  camW: number;
  camY: number;
  spanY: number;
  spanX: number;
  budAnchor: [number, number, number];
}

export const FLOWER_PRESETS: FlowerPreset[] = [
  { id: 'waterlily', label: 'Blue Water Lily', badge: 'Blue Water Lily · Point-Lines', camW: 6.2, camY: -0.95, spanY: 2.45, spanX: 2.80, budAnchor: [0, 0, 0] },
  { id: 'lily',      label: 'Stargazer Lily',  badge: 'Stargazer Lily · Point-Lines',  camW: 6.2, camY:  0.24, spanY: 2.15, spanX: 1.95, budAnchor: [0, -2.55, -0.20] },
  { id: 'rose',      label: 'Rose',            badge: 'Garden Rose · Point-Lines',     camW: 7.2, camY:  0.26, spanY: 2.65, spanX: 2.45, budAnchor: [0, -2.55, -0.20] },
  { id: 'spider',    label: 'Spider Lily',     badge: 'Red Spider Lily · Point-Lines', camW: 7.6, camY:  0.28, spanY: 2.85, spanX: 2.65, budAnchor: [0, -2.55, -0.20] },
  { id: 'sunflower', label: 'Sunflower',       badge: 'Sunflower · Point-Lines',       camW: 7.4, camY:  0.26, spanY: 2.75, spanX: 2.55, budAnchor: [0, -2.55, -0.20] },
  { id: 'lavender',  label: 'Lavender',        badge: 'Lavender · Point-Lines',        camW: 7.4, camY:  0.26, spanY: 2.75, spanX: 2.45, budAnchor: [0, -2.55, -0.20] },
  { id: 'hydrangea', label: 'Hydrangea',       badge: 'Hydrangea · Point-Lines',       camW: 7.2, camY:  0.26, spanY: 2.65, spanX: 2.45, budAnchor: [0, -2.55, -0.20] },
  { id: 'tulip',     label: 'Tulip',           badge: 'Tulip · Point-Lines',           camW: 7.6, camY:  0.28, spanY: 2.85, spanX: 2.55, budAnchor: [0, -2.55, -0.20] },
  { id: 'bouquet',   label: 'Mixed Bouquet',   badge: 'Mixed Bouquet · Point-Lines',   camW: 7.8, camY:  0.28, spanY: 2.95, spanX: 2.75, budAnchor: [0, -2.55, -0.20] },
];

export const FLOWER_PRESET_MAP: Record<FlowerId, FlowerPreset> = Object.fromEntries(
  FLOWER_PRESETS.map((preset) => [preset.id, preset])
) as Record<FlowerId, FlowerPreset>;

/**
 * Opening/closing and growth calibration matching Vespera's hand-tracking
 * contract (`useHandTracker.ts` pinchDistancesRef: [leftDist, rightDist]).
 */
export const FLOWER_CALIBRATION = {
  /** Normalized thumb-index distance at which a hand is considered pinched/closed. */
  PINCH_CLOSED_THRESHOLD: 0.05,
  /** Normalized distance span above threshold for full 0 -> 1 opening (0.05 -> 0.25). */
  PINCH_OPEN_SPAN: 0.20,
  /** Exponential lerp rate for left-hand stem growth. */
  STEM_GROWTH_LERP: 3.5,
  /** Spring constants for right-hand petal opening/closing (matches Bloom.tsx). */
  BLOOM_SPRING_TENSION: 72,
  BLOOM_SPRING_FRICTION: 13,
  BLOOM_MAX_OVERSHOOT: 1.08,
  /** Minimum resting visibility when hands are absent or pinched closed (dormant bud). */
  DORMANT_MIN_GROWTH: 0.18,
  DORMANT_MIN_BLOOM: 0.08,
} as const;
