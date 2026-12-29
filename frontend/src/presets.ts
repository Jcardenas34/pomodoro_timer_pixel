import type { Settings } from "./bridge";

/** A named timer the user can pick instead of Focus. TimerStore.java reads these too. */
export interface Preset {
  id: string;
  name: string;
  minutes: number;
  /** True: a work phase like Focus, logged and followed by a break. False: a one-off countdown. */
  breaks: boolean;
}

export const FOCUS_ID = "focus";
export const PRESET_NAME_MAX = 12; // what the box under the clock has room for
export const PRESET_MINUTES_MAX = 180;

type PresetSettings = Pick<Settings, "workMinutes" | "presets" | "preset">;

/** Every choice in the menu. Focus always comes first and takes its length from the settings. */
export function allPresets(s: PresetSettings): Preset[] {
  return [{ id: FOCUS_ID, name: "Focus", minutes: s.workMinutes, breaks: true }, ...s.presets];
}

/** The selected preset, or Focus if it no longer exists. */
export function activePreset(s: PresetSettings): Preset {
  const all = allPresets(s);
  return all.find((p) => p.id === s.preset) ?? all[0];
}
