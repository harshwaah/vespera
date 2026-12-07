# Vespera: Agent Context & Technical Architecture

This file serves as the single source of truth for coding agents, AI models, and future human contributors working on Vespera.

## 1. Overview
Vespera is a realtime gesture-powered visual instrument. It turns the tracked region between a user's hands into a realtime shader viewport or a 3D generative environment. The physical bounds of the user's hands define the digital canvas.

It supports multiple experiences managed via an `ExperienceRegistry`. Currently:
- **Effects:** 2D Fragment shader effects driven by bounding boxes.
- **Flowers:** A hybrid 3D botanical scene driven by procedural geometry and pinch distance interpolation.

## 2. Tech Stack
- **Framework:** React 18
- **Language:** TypeScript
- **3D Rendering:** React Three Fiber & Three.js
- **Shaders:** GLSL (WebGL 1.0 / WebGL 2.0 via Three.js)
- **Computer Vision:** MediaPipe Tasks Vision (Hand Landmarker)
- **Styling:** Tailwind CSS + Vanilla CSS

## 3. Rendering Pipeline
The application captures the user's webcam feed and feeds it into two parallel pipelines:
1. **MediaPipe Tracking Pipeline:** Analyzes frames to detect hand landmarks. Calculates the bounding box between the left and right hands.
2. **Three.js Shader Pipeline:** A single full-screen `<planeGeometry>` renders a fragment shader (`src/shaders/fragment.glsl`). The shader receives the webcam feed as a `uTexture` uniform.
   
The fragment shader uses the `uBox` uniform (calculated from MediaPipe) to determine whether a pixel is "inside" or "outside" the active area between the hands. 
- Pixels *outside* the box are rendered as desaturated grayscale.
- Pixels *inside* the box run complex generative effect math.

3. **Hybrid 3D Pipeline (Flowers Mode):** Uses `@react-three/drei` and standard Three.js primitives to render procedural geometry (`Stem` via `CatmullRomCurve3`) and instanced geometry (`Bloom` via `InstancedMesh`). The webcam feed is passed through via a transparent WebGL canvas and styled with CSS filters.

## 4. Gesture System
Tracking is handled in `src/hooks/useHandTracker.ts`.
- **Initialization:** MediaPipe's `HandLandmarker` is loaded via WASM.
- **Bounding Box:** The bounding box logic finds the outermost edges of the hands to form the interactive region.
- **Pinch Gestures:** 
  - For discrete events (Effects mode), a quick pinch triggers an effect switch (`setEffectIndex`).
  - For continuous events (Flowers mode), the raw distance between thumb and index finger is exported as a `[left, right]` tuple via `pinchDistancesRef`.

## 5. State Architecture
- **Global UI State:** Managed in `src/App.tsx`. Includes loading states, error states, and the currently selected effect index.
- **Performance State:** Bounding box coordinates (`boxRef`) and hand landmark data (`handsRef`) are stored in React `useRef` to avoid unnecessary re-renders. They are updated continuously in the `requestAnimationFrame` loop.
- **Shader Uniforms:** Updated every frame via `@react-three/fiber`'s `useFrame` hook in `EffectsCanvas.tsx`.

## 6. Effect & Experience System
The application is governed by `ExperienceRegistry.ts`, which allows scalable addition of new showcases.

**Effects Mode**
Effects are defined purely in math within `fragment.glsl`.
- Effects are routed based on the `uEffect` uniform (or `activeEffect` in GLSL).
- **Single Mode:** The entire bounding box renders one effect.
- **Triple Frame Mode (`uMode == 1.0`):** The bounding box is sliced horizontally into three independent strips. The top strip uses Ghost Glass, the middle uses the current user-selected effect, and the bottom uses Thermal Vision.

**Flowers Mode**
A WebGL1 Botanical Point-Lines generative system rendered over the live webcam feed (`alpha: true`, transparent clear color) and driven by continuous hand tracking.
- `FlowerConfig.ts` defines `FLOWER_PRESETS` (9 species: Blue Water Lily, Stargazer Lily, Rose, Spider Lily, Sunflower, Lavender, Hydrangea, Tulip, Mixed Bouquet), camera framing (`camW`, `camY`, `spanX`, `spanY`, `budAnchor`), and `FLOWER_CALIBRATION`.
- `botanicalBuilders.ts` generates deterministic point-cloud (`PTS`), hair (`HAIR`), filament (`FIL`), gossamer connection (`CONN`), water reflection (`REF`), and depth-occlusion (`DEPTH`) buffers for all 9 species.
- **Opening & Closing Calibration (`FLOWER_CALIBRATION`):**
  - Input: `pinchDistancesRef.current` `[leftDist, rightDist]` from `useHandTracker.ts` (2D Euclidean distance between thumb tip `#4` and index tip `#8` in normalized `[0, 1]` coordinates).
  - Mapping: `clamp((dist - 0.05) / 0.20, 0, 1)` — `0.05` (`PINCH_CLOSED_THRESHOLD`) is closed/pinched (`0.0`); `0.25` (`0.05 + PINCH_OPEN_SPAN`) is fully open (`1.0`).
  - **Left Hand (`leftDist` → `uGrowth`):** Smoothed via exponential lerp (`STEM_GROWTH_LERP = 3.5 * delta`) to drive vertical stem/leaf emergence from `uBudAnchor` (resting at `DORMANT_MIN_GROWTH = 0.18` when hands are absent or pinched).
  - **Right Hand (`rightDist` → `uBloom`):** Smoothed via damped spring physics (`BLOOM_SPRING_TENSION = 72`, `BLOOM_SPRING_FRICTION = 13`, `BLOOM_MAX_OVERSHOOT = 1.08`) to drive radial petal unfurling, spiral twist, and filament/hair extension (resting at `DORMANT_MIN_BLOOM = 0.08` as a closed bud).
  - **Species Switching:** Selecting a flower from the top selection navbar triggers a `closing` (0.42s) → geometry swap → `opening` (1.15s) transition (`uTransition`).
  - **Pointer & Touch Orbit:** Mouse hover/drag tilts the flower (`ax`, `ay`), and scroll wheel or two-finger pinch zooms (`0.55x`–`2.10x`).

## 7. Design Language
Vespera adheres to a **cinematic minimalism** design language.
- **Aesthetic:** Apple experimental demos, Teenage Engineering, Nothing, linear, museum-tech installations.
- **Typography:** Monospace, tracked out (`letter-spacing: 0.15em`), uppercase, small font sizes.
- **Colors:** Deep blacks, translucent blacks with `backdrop-filter: blur()`, soft whites, and low-opacity borders.
- **Copywriting:** Human, playful, tactile, and immediately understandable. 
  - *Do NOT use:* "Reveal the rift", "Shift reality", "Portal", "Dimension".
  - *USE:* "Raise your hands", "Pinch to switch effects", "Spotlight", "3 Frames".

## 8. Performance Constraints
- **NO duplicate texture reads:** Do not call `texture2D` inside complex loops or conditional branches if it can be pre-sampled. Vespera pre-samples necessary textures (e.g., base color, Sobel neighborhood) once at the top of the fragment shader.
- **NO React State for 60fps tracking:** Never put hand landmarks or bounding boxes in `useState`. Use `useRef` and mutate directly.
- **Avoid Expensive Shader Math where possible:** Use analytical gradients instead of complex branching.

## 9. Coding Rules
- **Naming Conventions:** Use clear, descriptive names. No "magic" or "sci-fi" variable names in code.
- **Shader Organization:** Keep helper functions at the top, pre-sampling in the middle, and effect routing at the bottom.
- **Component Boundaries:** Separation of concerns. `App.tsx` handles UI/State. `EffectsCanvas.tsx` handles Three.js. `OverlayCanvas.tsx` handles 2D hand skeleton rendering.

## 10. Extensibility & Future Expansion
**Adding a new 2D Effect:**
1. Update `EFFECT_NAMES` array in `EffectsCanvas.tsx`.
2. Add a new `else if (activeEffect < X.5)` block in `fragment.glsl`.
3. Keep the math performant and ensure it plays well with the Triple Frame slicing.

**Adding a new 3D Experience:**
1. Register it in `src/system/ExperienceRegistry.ts`.
2. Add conditional rendering for its canvas in `App.tsx`.
3. If it requires new tracking data, expose it through `useHandTracker.ts` using `useRef` to avoid React re-renders.
